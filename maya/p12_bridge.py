# -*- coding: utf-8 -*-
"""PlaybackTool Maya 双向桥接脚本（Python 2.7 / 3 兼容）。

在 Maya 脚本编辑器中运行：

    import sys
    sys.path.append(r"D:\\dsh-bin\\playbacktool\\maya")
    import p12_bridge
    p12_bridge.start()

播放器会监听 127.0.0.1:17891（设置 → Maya 同步 → 双向端口）。
本脚本连接后：
  - Maya 时间线变化 → 发送 {"type":"frame","frame":N}
  - 播放器拖动/播放 → 收到 {"type":"goto","frame":N} → 在主线程 set currentTime

Maya 2018（Python 2.7）到 2024（Python 3）均可用。
"""

from __future__ import print_function

import json
import os
import socket
import tempfile
import threading
import time

try:
    import maya.cmds as cmds
    from maya.utils import executeDeferred
except Exception:  # 在 Maya 外导入时允许语法检查/单元测试
    cmds = None
    executeDeferred = None
try:
    from maya.api import OpenMaya as om
except Exception:
    om = None

DEFAULT_HOST = '127.0.0.1'
DEFAULT_PORT = 17891
_port_source = 'default'
# 播放器启动时把实际监听端口写在这里：17891 被占用时会自动顺延到 17900+。
PORT_FILE = os.path.join(tempfile.gettempdir(), 'playbacktool_bridgeport.txt')


def resolve_port(port=None):
    """播放器写入的端口文件优先；显式 port 只在文件缺失/非法时使用。

    旧脚本常写死 17891，而播放器的端口被占用时会顺延到 17900+；
    以端口文件为准可以避免两边各连一个端口、反复重连。
    """
    global _port_source
    try:
        handle = open(PORT_FILE, 'r')
        try:
            text = handle.read().strip()
        finally:
            handle.close()
        value = int(text)
        if 1 <= value <= 65535:
            _port_source = 'file'
            return value
    except Exception:
        pass
    try:
        if port:
            value = int(port)
            if 1 <= value <= 65535:
                _port_source = 'explicit'
                return value
    except Exception:
        pass
    _port_source = 'default'
    return DEFAULT_PORT

_state = {
    'thread': None,
    'stop': None,
    'sock': None,
    'job': None,
    'port': DEFAULT_PORT,
    'host': DEFAULT_HOST,
    'last_apply': 0.0,
    'event_cb': None,
}


def _log(message):
    print('[PlaybackTool] ' + message)


def _set_frame(frame):
    if cmds is None:
        return False
    value = int(round(float(frame)))
    _state['last_apply'] = time.time()
    try:
        cmds.currentTime(value, edit=True, update=True)
    except Exception:
        cmds.currentTime(value, edit=True)
    return True


def _apply_goto(frame):
    """由 executeDeferred 投递到 Maya 主线程。"""
    try:
        _set_frame(frame)
    except Exception as exc:
        _log('set frame failed: %r' % (exc,))


def _current_frame():
    if cmds is None:
        return 1
    try:
        return int(round(cmds.currentTime(query=True)))
    except Exception:
        return 1


def _send(obj):
    sock = _state.get('sock')
    if not sock:
        return False
    try:
        sock.sendall((json.dumps(obj) + '\n').encode('utf-8'))
        return True
    except Exception:
        return False


def _on_time_changed(*_args):
    # 播放器回推后 Maya 会触发 timeChanged；极短时间内的回传忽略，避免循环。
    if time.time() - _state.get('last_apply', 0.0) < 0.15:
        return
    _send({'type': 'frame', 'frame': _current_frame()})


def _register_time_events():
    """优先用 OpenMaya 事件回调（拖动时逐帧触发），失败再用 scriptJob。"""
    remove_time_events()
    if om is not None:
        try:
            _state['event_cb'] = om.MEventMessage.addEventCallback('timeChanged', _on_time_changed)
            return 'OpenMaya'
        except Exception as exc:
            _log('OpenMaya timeChanged failed: %r' % (exc,))
    if cmds is not None:
        try:
            _state['job'] = cmds.scriptJob(event=['timeChanged', _on_time_changed], protected=True)
            return 'scriptJob'
        except Exception as exc:
            _log('scriptJob failed: %r' % (exc,))
    return None


def remove_time_events():
    cb = _state.get('event_cb')
    if cb is not None and om is not None:
        try:
            om.MEventMessage.removeCallback(cb)
        except Exception:
            pass
    _state['event_cb'] = None
    job = _state.get('job')
    if job and cmds is not None:
        try:
            cmds.scriptJob(kill=job, force=True)
        except Exception:
            pass
    _state['job'] = None


def _reader(sock):
    buffer = b''
    while not _state['stop'].is_set():
        try:
            chunk = sock.recv(4096)
        except Exception:
            break
        if not chunk:
            break
        buffer += chunk
        while b'\n' in buffer:
            line, buffer = buffer.split(b'\n', 1)
            line = line.strip()
            if not line:
                continue
            try:
                message = json.loads(line.decode('utf-8'))
            except Exception:
                continue
            if not isinstance(message, dict):
                continue
            if message.get('type') == 'goto':
                frame = message.get('frame')
                if isinstance(frame, (int, float)) and 1 <= frame <= 1000000:
                    if executeDeferred is not None:
                        executeDeferred(_apply_goto, frame)
                    else:
                        _apply_goto(frame)
    try:
        sock.close()
    except Exception:
        pass
    _state['sock'] = None


def _heartbeat(sock, stop):
    """每 5 秒发一次 ping；写失败说明对端已断，主动退出。"""
    while not stop.is_set():
        stop.wait(5.0)
        if stop.is_set():
            return
        try:
            sock.sendall(b'{"type":"ping"}\n')
        except Exception:
            return


def _connect_loop(host, port):
    stop = _state['stop']
    last_reason = None
    while not stop.is_set():
        # 每次重连都重新解析端口文件：播放器重启后端口可能变了。
        target = resolve_port(port)
        try:
            sock = socket.create_connection((host, target), 2.0)
        except Exception as exc:
            reason = getattr(exc, 'errno', None) or repr(exc)
            if reason != last_reason:
                _log('connect %s:%s failed (%s); retrying every 2s' % (host, target, reason))
                last_reason = reason
            stop.wait(2.0)
            continue
        last_reason = None
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        _state['sock'] = sock
        _send({'type': 'hello', 'app': 'maya', 'version': 1})
        _send({'type': 'frame', 'frame': _current_frame()})
        _log('connected to %s:%d' % (host, target))
        beat = threading.Thread(target=_heartbeat, args=(sock, stop))
        beat.setDaemon(True)
        beat.start()
        _reader(sock)
        _log('disconnected from %s:%d, reconnecting...' % (host, target))
        stop.wait(1.0)


def start(host=DEFAULT_HOST, port=None):
    """启动双向桥；重复调用会先停止旧连接。

    不传 port 时自动读取播放器写入的端口文件（%TEMP%\\playbacktool_bridgeport.txt），
    所以播放器换端口后无需改脚本，重新 start() 即可。
    """
    if cmds is None:
        raise RuntimeError('p12_bridge 只能在 Maya 内运行')
    stop()
    _state['host'] = host or DEFAULT_HOST
    _state['port'] = resolve_port(port)
    _state['stop'] = threading.Event()
    thread = threading.Thread(target=_connect_loop, args=(_state['host'], _state['port']))
    thread.daemon = True
    thread.start()
    _state['thread'] = thread
    mode = _register_time_events()
    _log('time events: %s' % (mode or 'none'))
    _log('bridge starting -> %s:%d (port source: %s, file: %s, module: %s)' % (_state['host'], _state['port'], _port_source, PORT_FILE, __name__))
    return True


def stop():
    """停止桥接并清理 scriptJob。"""
    if _state.get('stop') is not None:
        _state['stop'].set()
    sock = _state.get('sock')
    if sock is not None:
        try:
            sock.close()
        except Exception:
            pass
    _state['sock'] = None
    remove_time_events()
    _state['thread'] = None
    _log('bridge stopped')


def status():
    return {
        'connected': _state.get('sock') is not None,
        'host': _state.get('host'),
        'port': _state.get('port'),
    }

def selfcheck(host=DEFAULT_HOST, port=None, verbose=True):
    """打印并返回当前桥接/端口/脚本诊断信息（Maya 内运行）。"""
    import sys
    target = resolve_port(port)
    info = {
        'module': __name__,
        'script': globals().get('__file__', ''),
        'python': sys.version.split()[0],
        'host': host or DEFAULT_HOST,
        'port_file': PORT_FILE,
        'port_file_value': None,
        'port_source': _port_source,
        'resolved_port': target,
        'connected': _state.get('sock') is not None,
        'maya_version': None,
        'command_ports': [],
    }
    try:
        handle = open(PORT_FILE, 'r')
        try:
            info['port_file_value'] = handle.read().strip()
        finally:
            handle.close()
    except Exception:
        pass
    if cmds is not None:
        try:
            info['maya_version'] = cmds.about(version=True)
        except Exception:
            pass
        try:
            ports = cmds.commandPort(query=True, list=True)
            info['command_ports'] = list(ports or [])
        except Exception:
            pass
    if verbose:
        print(json.dumps(info, ensure_ascii=False, indent=2, sort_keys=True))
    return info



if __name__ == '__main__':
    print('Run p12_bridge.start() inside Maya; this module only defines the bridge.')
