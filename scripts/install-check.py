import os, subprocess, time, ctypes
from pathlib import Path

root = Path(r'C:\Users\oneha\axiom-terminal')
installer = root / 'dist' / 'AXIOM-Terminal-1.0.0-win-x64.exe'
target = Path(r'C:\Users\oneha\AppData\Local\Temp\axiom-install-test')

print('installer:', installer, installer.stat().st_size, 'bytes')
if target.exists():
    import shutil
    shutil.rmtree(target, ignore_errors=True)

proc = subprocess.Popen([str(installer), '/S', f'/D={target}'])
code = proc.wait(timeout=240)
print('installer exit:', code)
print('installed exe exists:', (target / 'AXIOM Terminal.exe').exists())
print('resources:', len(list((target / 'resources').glob('*'))) if (target / 'resources').exists() else 0)

start = Path(os.environ['APPDATA']) / 'Microsoft' / 'Windows' / 'Start Menu' / 'Programs'
shortcuts = [p.name for p in start.glob('*AXIOM*')]
print('start menu shortcuts:', shortcuts)

if (target / 'AXIOM Terminal.exe').exists():
    subprocess.Popen([str(target / 'AXIOM Terminal.exe')])
    time.sleep(8)
    windows = []
    WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def cb(hwnd, _):
        if ctypes.windll.user32.IsWindowVisible(hwnd):
            n = ctypes.windll.user32.GetWindowTextLengthW(hwnd)
            if n:
                buf = ctypes.create_unicode_buffer(n + 1)
                ctypes.windll.user32.GetWindowTextW(hwnd, buf, n + 1)
                windows.append(buf.value)
        return True
    ctypes.windll.user32.EnumWindows(WNDENUMPROC(cb), 0)
    print('AXIOM windows after launch:', [w for w in windows if 'AXIOM' in w.upper()])

