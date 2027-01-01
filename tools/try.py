"""Uses the installed app on an emulator as a person would. Run by .github/workflows/android.yml. Pictures go to shots/."""
import os, re, subprocess, sys, time
os.makedirs('shots', exist_ok=True); P = 'app.bosla'
def adb(*a, ok=True): r = subprocess.run(['adb', *a], capture_output=True, timeout=60); return r.stdout.decode(errors='replace')
def sh(c): return adb('shell', c)
def shot(n):
    with open(f'shots/{n}.png', 'wb') as f: f.write(subprocess.run(['adb', 'exec-out', 'screencap', '-p'], capture_output=True, timeout=60).stdout)
def screen():
    for _ in range(4):
        sh('uiautomator dump /sdcard/u.xml'); x = sh('cat /sdcard/u.xml')
        if '<node' in x: return x
        time.sleep(1)
    return ''
def find(t, wait=15):
    end = time.time() + wait
    while time.time() < end:
        for n in re.findall(r'<node [^>]*>', screen()):
            if re.search(rf'(text|content-desc)="[^"]*{re.escape(t)}', n):
                a = list(map(int, re.search(r'bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"', n).groups()))
                if a[2] > a[0] and a[3] > a[1]: return (a[0] + a[2]) // 2, (a[1] + a[3]) // 2
    return None
def tap(t, wait=15):
    at = find(t, wait)
    if not at: shot('failed'); open('shots/screen.xml', 'w').write(screen()); open('shots/log.txt', 'w').write(adb('logcat', '-d')[-60000:]); sys.exit(f'FAIL: no "{t}" on the screen')
    sh(f'input tap {at[0]} {at[1]}'); time.sleep(1)
def need(c, w):
    print(('ok   ' if c else 'FAIL ') + w, flush=True)
    if not c: shot('failed'); open('shots/log.txt', 'w').write(adb('logcat', '-d')[-60000:]); sys.exit(1)
def geo(la, lo): adb('emu', 'geo', 'fix', f'{lo:.6f}', f'{la:.6f}', '10', '8')
def walk(n, la0, step, gap=1.2):
    for i in range(n): geo(la0 + i * step, 47.9774); time.sleep(gap)
def file(n): return sh(f'run-as {P} cat {n}')

print(adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk')); adb('logcat', '-c'); sh('settings put secure location_mode 3')
geo(29.3759, 47.9774); sh(f'am start -W -n {P}/.MainActivity'); time.sleep(6); shot('1-open')
tap('شغّل البوصلة', 40); time.sleep(1); shot('2-permission')
for t in ('While using', 'أثناء استخدام'):
    if find(t, 4): tap(t); break
walk(4, 29.3759, 0); need(find('دقة', 20), 'GPS reaches the screens'); shot('3-compass')
adb('emu', 'sensor', 'set', 'magnetic-field', '0:-20:-40'); time.sleep(1)
need(not find('ما فيه حساس', 2), 'the compass sensor answers')
sh(f'pm grant {P} android.permission.POST_NOTIFICATIONS')
tap('سجّل دربي'); walk(6, 29.3759, .0004); need('TripService' in sh(f'dumpsys activity services {P}'), 'tracking service runs'); shot('4-track')
n0 = len(re.findall(r'^\[', sh(f"run-as {P} sh -c 'cat files/trip-*'"), re.M))
sh('input keyevent KEYCODE_SLEEP'); time.sleep(2); walk(12, 29.3783, .0004)
n1 = len(re.findall(r'^\[', sh(f"run-as {P} sh -c 'cat files/trip-*'"), re.M)); need(n1 >= n0 + 8, f'keeps drawing with the screen off ({n0} -> {n1} points)')
sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); time.sleep(3); shot('5-after-sleep')
m = re.search(r'text="([\d.]+) ?(متر|كم)', screen()); print('track on screen:', m and m.group(0))
# the way back, and the alert with the screen off
adb('logcat', '-c'); at = find('كم', 5); tap('كم'); tap('ارجع على نفس دربي'); time.sleep(3); shot('6-back')
sh('input keyevent KEYCODE_SLEEP'); time.sleep(1); walk(18, 29.3827, -.0004)
note = sh('dumpsys notification --noredact'); need('قربت من' in note, 'rings near the target with the screen off')
sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); time.sleep(2); sh('cmd statusbar expand-notifications'); time.sleep(2); shot('7-notification'); sh('cmd statusbar collapse'); time.sleep(1)
# the widget's save button, from closed
sh(f'am start -n {P}/.MainActivity -a app.bosla.save'); time.sleep(3); geo(29.376, 47.9774); need(find('انحفظ موقعك', 15), 'the save button saves this place'); shot('8-saved'); tap('تم')
# closed by force and opened again: everything is still there
sh(f'am force-stop {P}'); sh(f'am start -W -n {P}/.MainActivity -a app.bosla.places'); time.sleep(5); need(find('موقع 1', 15), 'saved places survive a restart'); shot('9-places')
sh('svc wifi disable; svc data disable'); sh(f'am force-stop {P}'); sh(f'am start -W -n {P}/.MainActivity -a app.bosla.radar'); time.sleep(6); need(find('رادار', 15), 'opens with no network'); shot('10-radar')
sh('svc wifi enable; svc data enable'); time.sleep(8); tap('خريطة'); time.sleep(12); shot('11-map')
crash = adb('logcat', '-d', '-b', 'crash'); need(P not in crash, 'no crash'); js = [l for l in adb('logcat', '-d').splitlines() if 'Uncaught' in l]; need(not js, f'no script errors {js[:3]}')
