import ctypes, sys, time
from PIL import ImageGrab

windows = []
WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)

def callback(hwnd, _):
    if ctypes.windll.user32.IsWindowVisible(hwnd):
        length = ctypes.windll.user32.GetWindowTextLengthW(hwnd)
        if length:
            buf = ctypes.create_unicode_buffer(length + 1)
            ctypes.windll.user32.GetWindowTextW(hwnd, buf, length + 1)
            windows.append((hwnd, buf.value))
    return True

ctypes.windll.user32.EnumWindows(WNDENUMPROC(callback), 0)
print("WINDOWS:", [(hex(h), t) for h, t in windows[:40]])
matches = [h for h, t in windows if 'AXIOM' in t.upper()]
if not matches:
    print("NO AXIOM WINDOW")
    sys.exit(1)
hwnd = matches[0]
ctypes.windll.user32.SetWindowPos(hwnd, -2, 0, 0, 0, 0, 3)
ctypes.windll.user32.SwitchToThisWindow(hwnd, True)
time.sleep(1.5)
path = sys.argv[1] if len(sys.argv) > 1 else 'axiom.png'
ImageGrab.grab().save(path)
print("SAVED", path)
ctypes.windll.user32.SetWindowPos(hwnd, -2, 0, 0, 0, 0, 0x0043)

