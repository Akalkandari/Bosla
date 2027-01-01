"""Uses the installed app on an emulator as a person would. Run by .github/workflows/android.yml. Pictures go to shots/."""
import json, os, re, subprocess, sys, time, urllib.request, websocket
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
def js(e):   # asks the page itself: the moving needle never lets Android's own screen reader settle
    for n in range(20):
        try:
            pid = sh(f'pidof {P}').strip(); adb('forward', 'tcp:9333', f'localabstract:webview_devtools_remote_{pid}')
            t = [x for x in json.load(urllib.request.urlopen('http://127.0.0.1:9333/json', timeout=5)) if x['type'] == 'page'][0]
            w = websocket.create_connection(t['webSocketDebuggerUrl'], timeout=10, suppress_origin=True)
            w.send(json.dumps({'id': 1, 'method': 'Runtime.evaluate', 'params': {'expression': e, 'returnByValue': True, 'awaitPromise': True}}))
            while True:
                m = json.loads(w.recv())
                if m.get('id') == 1: w.close(); return m['result']['result'].get('value')
        except Exception as x: err = x; time.sleep(1)
    print('page not reachable', err); return None
def see(t, wait=15):
    end = time.time() + wait
    while time.time() < end:
        if t in (js("[...document.querySelectorAll('body, dialog[open]')].map(e => e.innerText).join(' ')") or ''): return True
        time.sleep(.5)
    return False
def tap(t, wait=15):   # a real finger on the real place of the button
    end = time.time() + wait
    while time.time() < end:
        r = js("(() => { const t = %s, top = document.querySelector('dialog[open]') || document; const b = [...top.querySelectorAll('button, a, [data-a], summary')].find(e => (e.innerText + (e.getAttribute('aria-label') || '')).includes(t) && e.getClientRects().length); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, devicePixelRatio] })()" % json.dumps(t))
        if r:
            sh(f'input tap {int(r[0] * r[2])} {int(r[1] * r[2] + BAR)}'); time.sleep(1.2); return
        time.sleep(.5)
    need(False, f'button "{t}"')
def need(c, w):
    print(('ok   ' if c else 'FAIL ') + w, flush=True)
    if not c: shot('failed'); open('shots/log.txt', 'w').write(adb('logcat', '-d')[-60000:]); sys.exit(1)
def geo(la, lo): adb('emu', 'geo', 'fix', f'{lo:.6f}', f'{la:.6f}', '10', '8')
def walk(n, la0, step, gap=1.2):
    for i in range(n): geo(la0 + i * step, 47.9774); time.sleep(gap)
def file(n): return sh(f'run-as {P} cat {n}')

print(adb('install', '-r', 'android/app/build/outputs/apk/debug/app-debug.apk')); adb('logcat', '-c'); sh('settings put secure location_mode 3')
geo(29.3759, 47.9774); sh(f'am start -W -n {P}/.MainActivity'); time.sleep(6); shot('1-open')
BAR = int(re.search(r'statusBars frame=\[0,0\]\[\d+,(\d+)\]', sh('dumpsys window') ).group(1)) if re.search(r'statusBars frame=\[0,0\]\[\d+,(\d+)\]', sh('dumpsys window')) else int(js('(screen.height - innerHeight) * devicePixelRatio') * .6)
print('status bar', BAR)
tap('شغّل البوصلة', 40); time.sleep(1); shot('2-permission')
for t in ('While using', 'أثناء استخدام'):
    at = find(t, 4)
    if at: sh(f'input tap {at[0]} {at[1]}'); break
walk(4, 29.3759, 0); need(see('دقة', 20), 'GPS reaches the screens'); shot('3-compass')
adb('emu', 'sensor', 'set', 'magnetic-field', '0:-20:-40'); time.sleep(1)
need(not see('ما فيه حساس', 2), 'the compass sensor answers')
sh(f'pm grant {P} android.permission.POST_NOTIFICATIONS')
tap('سجّل دربي'); walk(6, 29.3759, .0004); need('TripService' in sh(f'dumpsys activity services {P}'), 'tracking service runs'); shot('4-track')
n0 = len(re.findall(r'^\[', sh(f"run-as {P} sh -c 'cat files/trip-*'"), re.M))
sh('input keyevent KEYCODE_SLEEP'); time.sleep(2); walk(12, 29.3783, .0004)
n1 = len(re.findall(r'^\[', sh(f"run-as {P} sh -c 'cat files/trip-*'"), re.M)); need(n1 >= n0 + 8, f'keeps drawing with the screen off ({n0} -> {n1} points)')
sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); time.sleep(3); shot('5-after-sleep')
drawn = re.search(r'(\d+) متر', js("document.querySelector('[data-act=rec]').innerText") or ''); print('track on screen:', drawn and drawn.group(1)); need(drawn and int(drawn.group(1)) > 500, 'the screens took over what was drawn in the dark')
# the way back, and the alert with the screen off
adb('logcat', '-c'); js("document.querySelector('[data-act=rec]').click()"); time.sleep(1); tap('ارجع على نفس دربي'); time.sleep(3); shot('6-back')
sh('input keyevent KEYCODE_SLEEP'); time.sleep(1); walk(18, 29.3827, -.0004)
note = sh('dumpsys notification --noredact'); need('قربت من' in note, 'rings near the target with the screen off')
sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); time.sleep(2); sh('cmd statusbar expand-notifications'); time.sleep(2); shot('7-notification'); sh('cmd statusbar collapse'); time.sleep(1)
# the widget's save button, from closed
sh(f'am start -n {P}/.MainActivity -a app.bosla.save'); time.sleep(3); geo(29.376, 47.9774); need(see('انحفظ موقعك', 15), 'the save button saves this place'); shot('8-saved'); tap('تم')
# closed by force and opened again: everything is still there
sh(f'am force-stop {P}'); sh(f'am start -W -n {P}/.MainActivity -a app.bosla.places'); time.sleep(5); need(see('موقع 1', 15), 'saved places survive a restart'); shot('9-places')
sh('svc wifi disable; svc data disable'); sh(f'am force-stop {P}'); sh(f'am start -W -n {P}/.MainActivity -a app.bosla.radar'); time.sleep(6); need(see('رادار', 15), 'opens with no network'); shot('10-radar')
sh('svc wifi enable; svc data enable'); time.sleep(8); js("document.querySelector('[data-act=mapkind][data-v=map]').click()"); time.sleep(12); shot('11-map')
# the newer tools: an official tide table, the anchor, a danger and a trip, all with the screen off
js("document.querySelector('[data-tab=sky]').click()"); time.sleep(6); print('tide table:', see('الجدول الرسمي', 20)); js("document.querySelector('#v-sky').scrollTo(0, 420)"); time.sleep(1); shot('12-tide')
js('''localStorage.setItem('bosla.wp', JSON.stringify([['aaaaaa1', 'قصار', 'risk', 29.3830], ['aaaaaa2', 'أول', 'pin', 29.3890], ['aaaaaa3', 'ثاني', 'pin', 29.3990]].map(([id, name, cat, lat]) => ({ id, t: 1, name, note: '', cat, lat, lng: 47.9774 }))))''')
time.sleep(6); geo(29.376, 47.9774); sh(f'am force-stop {P}'); sh(f'am start -W -n {P}/.MainActivity'); time.sleep(5); js("document.querySelector('[data-tab=compass]').click(); document.querySelector('[data-act=stopgoal]')?.click()"); walk(4, 29.376, 0)
def night(): sh('input keyevent KEYCODE_SLEEP'); time.sleep(1.5)
def morning(): sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); time.sleep(3)
notes = lambda: sh('dumpsys notification --noredact')
tap('أدوات'); shot('13-tools'); tap('حارس المخطاف'); tap('المخطاف نازل'); need(see('المخطاف:', 10), 'the anchor is watched'); adb('logcat', '-c')
night(); walk(5, 29.376, 0); need('المخطاف انسحب' not in notes(), 'no alarm while the boat stays'); walk(8, 29.3764, .0004); n = notes(); need('المخطاف انسحب' in n, 'the anchor alarm rings with the screen off'); walk(8, 29.3796, .0004)
need('خطر قريب' in notes(), 'danger is told with the screen off'); morning(); need(see('المخطاف انسحب', 10), 'the alarm is on the screen too'); far = re.search(r'(\d+) متر', js("document.querySelector('#afar')?.innerText") or ''); need(far and int(far.group(1)) > 300, f'with the true distance ({far and far.group(1)})'); shot('14-anchor'); tap('سكّت الصوت'); time.sleep(2)
live = [l for l in notes().split('NotificationRecord(')[1:] if P in l[:200] and 'المخطاف انسحب' in l.split('mHistory')[0][:6000] and 'id=3 ' in l[:300]]; need(not live, 'the alarm stops when answered')
tap('أدوات'); tap('حارس المخطاف'); tap('ارفع المخطاف'); tap('أدوات'); tap('رحلة بأكثر'); tap('رحلة جديدة'); tap('أول'); tap('ثاني'); tap('احفظ وابدأ'); need(see('1 من 2', 10), 'the trip starts')
night(); walk(16, 29.3832, .0004); need('وصلت أول' in notes(), 'first stop reached in the dark'); morning(); need(see('2 من 2', 10), 'the trip went on to the second stop'); shot('15-trip')
crash = adb('logcat', '-d', '-b', 'crash'); need(P not in crash, 'no crash'); bad = [l for l in adb('logcat', '-d').splitlines() if 'Uncaught' in l]; need(not bad, f'no script errors {bad[:3]}')
