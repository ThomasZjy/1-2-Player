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

import sys

try:
    import maya.cmds as cmds
except Exception:
    cmds = None

DEFAULT_PORT = 17890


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
    """启动 Maya commandPort。必须在 Maya 主线程（脚本编辑器）调用。"""
    if cmds is None:
        raise RuntimeError('playbacktool_bridge 只能在 Maya 内运行')
    port = int(port)
    try:
        cmds.commandPort(name=':' + str(port), close=True)
    except Exception:
        pass
    cmds.commandPort(name=':' + str(port), sourceType='python', noreturn=True)
    print('[PlaybackTool] commandPort listening on 127.0.0.1:%d' % port)
    print('[PlaybackTool] 在播放器中启用 Maya 同步，端口设为 %d' % port)
    return True


def stop(port=DEFAULT_PORT):
    """关闭 commandPort。"""
    if cmds is None:
        return False
    try:
        cmds.commandPort(name=':' + str(port), close=True)
        print('[PlaybackTool] commandPort closed')
        return True
    except Exception as exc:
        print('[PlaybackTool] close failed: %s' % repr(exc))
        return False
