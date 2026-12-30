#!/usr/bin/env python3
"""Play every function with its stored net in headless Firefox and check starting up. Needs only Python 3 and Firefox."""
import functools, http.server, json, os, shutil, socket, subprocess, sys, tempfile, threading, time

GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'game')
MAC = '/Applications/Firefox.app/Contents/MacOS/firefox'


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Firefox:
    """Just enough of Firefox's Marionette protocol to open a page and run JavaScript in it."""

    def __init__(self, path, profile):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            port = s.getsockname()[1]
        with open(os.path.join(profile, 'user.js'), 'w') as f:
            # no start page, so the tests work without a network
            f.write(f'user_pref("marionette.port", {port});'
                    'user_pref("browser.startup.page", 0);'
                    'user_pref("browser.startup.homepage_override.mstone", "ignore");')
        self.process = subprocess.Popen(
            [path, '--headless', '--marionette', '--no-remote', '--profile', profile],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(150):
            try:
                self.socket = socket.create_connection(('127.0.0.1', port), 1)
                break
            except OSError:
                time.sleep(.2)
        else:
            raise RuntimeError('Firefox did not start')
        self.socket.settimeout(60)
        self.stream, self.count = self.socket.makefile('rb'), 0
        self._read()
        self.call('WebDriver:NewSession', {})

    def _read(self):
        size = b''
        while not size.endswith(b':'):
            byte = self.stream.read(1)
            if not byte:
                raise RuntimeError('Firefox closed the connection')
            size += byte
        return json.loads(self.stream.read(int(size[:-1])))

    def call(self, method, params):
        self.count += 1
        data = json.dumps([0, self.count, method, params]).encode()
        self.socket.sendall(str(len(data)).encode() + b':' + data)
        reply = self._read()
        if reply[2]:
            raise RuntimeError(reply[2]['message'])
        return reply[3]

    def open(self, url):
        self.call('WebDriver:Navigate', {'url': url})
        time.sleep(1)
        self.js('window.E = []; addEventListener("error", e => E.push(e.message + " @ " + e.filename + ":" + e.lineno)); 0')

    def js(self, code):
        args = {'script': 'return window.eval(arguments[0])', 'args': [code], 'sandbox': None}
        return self.call('WebDriver:ExecuteScript', args)['value']

    def quit(self):
        try:
            self.call('Marionette:Quit', {'flags': ['eForceQuit']})
        finally:
            self.process.wait(20)


failures = []


def check(name, ok, detail=''):
    print(('ok    ' if ok else 'FAIL  ') + name + ('' if ok or not detail else f'  ({detail})'), flush=True)
    if not ok:
        failures.append(name)


# play each function with its stored net, folds and all, and list those that don't end on 100%
PLAY = '''(() => {
  const bad = [];
  for (const l of LEVELS) {
    runs.pick[l.stage] = l.id; start(l); press();
    for (let d = 0; d < depth(); d++) {
      lines[d] = l.best[d].map(q => ({ l: q, t: 0 })); press();
      for (let i = 0; i < 200 && phase === 'folding'; i++) update(.05);
      if (phase === 'look') press();
    }
    for (let i = 0; i < 500; i++) update(.05);
    draw();
    if (phase !== 'score' || mine.score !== 100 || dots.some(d => !Number.isFinite(d.px))) bad.push(l.id);
  }
  return [LEVELS.length, bad];
})()'''


def run(browser, url):
    browser.open(url)
    check('the menu loads', browser.js('phase === "menu" && !$("menu").hidden && $("nogl").hidden'))
    count, bad = browser.js(PLAY)
    check(f'all {count} functions score 100% with their stored nets', count > 0 and not bad, ', '.join(bad))
    browser.js('''(() => { const l = byId('bowl'); start(l); lines = l.best.map(L => L.map(q => ({ l: q, t: 0 }))); layer = depth() - 1;
        best = { ...best, r2: best.r2 - .1 }; finish(); view.tab = depth() + 1; })(); 0''')
    check('beating the stored net is noticed', 'beats' in browser.js('insight()'))
    # deal many games, then put the player's own game and scores back
    deal = browser.js("""(() => { const was = runs, had = saved, n = {}; saved = {};
      for (let i = 0; i < 3000; i++) { newRun(); for (const id of runs.pick) n[id] = 1; }
      saved = had; setRun(was); return [LEVELS.filter(l => !!l.hard === !!n[l.id]).map(l => l.id), STAGES.map((_, i) => LEVELS.filter(l => l.stage === i && n[l.id]).length)]; })()""")
    check('every function can come up except the ones held back', not deal[0] and min(deal[1]) > 1, str(deal))
    check('no errors along the way', not browser.js('E.length'), str(browser.js('E')))

    for name, change in (('without scores', 'delete r.score'), ('with broken scores', 'r.score = "x"'), ('with unknown functions', 'r.pick[0] = "gone"')):
        browser.js(f'(() => {{ newRun(); const r = JSON.parse(localStorage.getItem("relurunner.run2")); {change}; localStorage.setItem("relurunner.run2", JSON.stringify(r)); }})(); 0')
        browser.open(url)
        browser.js('$("play").click(); 0')
        check(f'a save {name} starts a new game', browser.js('phase === "look" && frames > 0 && runs.score.length === 0 && !E.length'))

    browser.open(url)
    browser.js('GFX.init = () => { throw Error("shader"); }; boot(); 0')
    check('a graphics failure shows the message', browser.js('$("menu").hidden && !$("nogl").hidden'))


def main():
    path = os.environ.get('FIREFOX') or shutil.which('firefox') or (MAC if os.path.exists(MAC) else None)
    if not path:
        sys.exit('Firefox not found. Set the FIREFOX environment variable to its path.')
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=GAME))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as profile:
        browser = Firefox(path, profile)
        try:
            run(browser, f'http://127.0.0.1:{server.server_port}/')
        finally:
            browser.quit()
    server.shutdown()
    print(f'{len(failures)} failed' if failures else 'all passed')
    sys.exit(1 if failures else 0)


if __name__ == '__main__':
    main()
