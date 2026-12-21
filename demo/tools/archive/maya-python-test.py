import json, socket, sys, threading, time, types

# --- stub maya package ---
applied = []
callbacks = {}
def currentTime(value=None, edit=False, update=False, query=False):
    if query:
        return 55
    applied.append(int(value))
    return value
def executeDeferred(func, *args):
    func(*args)
def scriptJob(event=None, protected=False, kill=None, force=False):
    if kill is not None:
        return None
    callbacks['timeChanged'] = event[1]
    return 1
cmds = types.ModuleType('maya.cmds'); cmds.currentTime = currentTime; cmds.scriptJob = scriptJob
utils = types.ModuleType('maya.utils'); utils.executeDeferred = executeDeferred
maya = types.ModuleType('maya'); maya.cmds = cmds; maya.utils = utils
sys.modules['maya'] = maya; sys.modules['maya.cmds'] = cmds; sys.modules['maya.utils'] = utils
sys.path.insert(0, 'maya')
import p12_bridge

received = []
server = socket.socket(); server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(('127.0.0.1', 0)); server.listen(1)
port = server.getsockname()[1]
conn_box = {}
def serve():
    conn, _ = server.accept(); conn_box['c'] = conn
    buf = b''
    conn.sendall((json.dumps({'type':'welcome','app':'1-2-Player'})+'\n').encode())
    conn.sendall((json.dumps({'type':'goto','frame':123})+'\n').encode())
    end = time.time() + 3
    while time.time() < end:
        try:
            chunk = conn.recv(4096)
        except Exception:
            break
        if not chunk: break
        buf += chunk
        while b'\n' in buf:
            line, buf = buf.split(b'\n', 1)
            if line.strip():
                received.append(json.loads(line.decode()))
threading.Thread(target=serve, daemon=True).start()
p12_bridge.start(port=port)
time.sleep(1.0)
# simulate Maya timeChanged after the goto cooldown
time.sleep(0.4)
callbacks['timeChanged']()
time.sleep(0.6)
p12_bridge.stop()
types_ = [m.get('type') for m in received]
ok = ('hello' in types_) and (123 in applied) and any(m.get('type')=='frame' and m.get('frame')==55 for m in received)
print(json.dumps({'types': types_, 'applied': applied, 'frameMsg': [m for m in received if m.get('type')=='frame'], 'ok': ok}, ensure_ascii=False))
sys.exit(0 if ok else 1)
