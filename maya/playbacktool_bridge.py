# -*- coding: utf-8 -*-
"""PlaybackTool Maya 端桥接脚本（commandPort 版）。

兼容 Maya 2018 (Python 2.7) 到 Maya 2024/2027 (Python 3)。

在 Maya 的 Python 脚本编辑器中运行一次：

    import sys
    sys.path.append(r"D:\\dsh-bin\\playbacktool\\maya")
    import playbacktool_bridge
    playbacktool_bridge.start()

播放器通过 Maya 官方 commandPort 连接，只发送固定格式的 set_frame 调用。
Maya 在自身主线程执行命令，避免 Python 线程直接调用 maya.cmds 的崩溃风险。
"""

from __future__ import print_function

import os
import sys
import tempfile

try:
    import maya.cmds as cmds
except Exception:
    cmds = None

DEFAULT_PORT = 17890
PORT_FILE = os.path.join(tempfile.gettempdir(), 'playbacktool_commandport.txt')

_state = {'port': None}


def _write_port_file(port):
    """把实际监听端口写到临时文件，播放器启动时优先读取。"""
    try:
        handle = open(PORT_FILE, 'w')
        try:
            handle.write(str(int(port)))
        finally:
            handle.close()
        return True
    except Exception:
        return False


def _clear_port_file():
    try:
        if os.path.exists(PORT_FILE):
            os.remove(PORT_FILE)
    except Exception:
        pass


def _open_port(port):
    try:
        cmds.commandPort(name=':' + str(port), close=True)
    except Exception:
        pass
    try:
        cmds.commandPort(name=':' + str(port), sourceType='python', noreturn=True)
        return True
    except Exception:
        return False


def set_frame(frame):
    """由 commandPort 在主线程调用。"""
    if cmds is None:
        return False
    value = int(round(float(frame)))
    try:
        cmds.currentTime(value, edit=True, update=True)
    except Exception:
        cmds.currentTime(value, edit=True)
    return True


def ping():
    return 'pong'


def start(port=DEFAULT_PORT):
    """启动 Maya commandPort；端口被占用时自动顺延到 17890-17899 的下一个空闲端口。"""
    if cmds is None:
        raise RuntimeError('playbacktool_bridge 只能在 Maya 内运行')
    try:
        requested = int(port)
    except Exception:
        requested = DEFAULT_PORT
    if _state.get('port'):
        print('[PlaybackTool] commandPort 已在监听 127.0.0.1:%d（无需重复启动）' % _state['port'])
        return True
    # 17891 是双向桥（p12_bridge）的默认端口，commandPort 必须避开它，否则两边互相抢端口。
    reserved = set([17891])
    if requested in reserved:
        requested = DEFAULT_PORT
    candidates = [requested] + [value for value in range(17890, 17900) if value != requested and value not in reserved]
    for value in candidates:
        if _open_port(value):
            _state['port'] = value
            _write_port_file(value)
            print('[PlaybackTool] commandPort listening on 127.0.0.1:%d' % value)
            if value != requested:
                print('[PlaybackTool] 端口 %d 已被占用，已自动改用 %d（播放器会自动跟随）' % (requested, value))
            print('[PlaybackTool] 在播放器中启用 Maya 同步即可，端口无需手动填写')
            return True
    raise RuntimeError('17890-17899（17891 保留给双向桥）都没有可用端口；请先在 Maya 里关闭旧的 commandPort 后重试')


def stop(port=DEFAULT_PORT):
    """关闭 commandPort。"""
    if cmds is None:
        return False
    value = _state.get('port') or int(port)
    try:
        cmds.commandPort(name=':' + str(value), close=True)
        _state['port'] = None
        _clear_port_file()
        print('[PlaybackTool] commandPort closed (%d)' % value)
        return True
    except Exception as exc:
        print('[PlaybackTool] close failed: %s' % repr(exc))
        return False
