# Browser test of every workspace against test/mock.js (no real accounts or API keys).
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright, expect

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
M, A = 'http://localhost:4100', 'http://localhost:3100'
env = dict(os.environ, PORT='3100', APP_URL=A, SUPABASE_URL=M, SUPABASE_ANON_KEY='anon', ANTHROPIC_API_KEY='k', ANTHROPIC_BASE_URL=M,
           GEMINI_API_KEY='k', GEMINI_BASE_URL=M, TAVILY_API_KEY='k', TAVILY_BASE_URL=M, YOUTUBE_API_KEY='k', YOUTUBE_BASE_URL=M,
           GOOGLE_TRENDS_BASE_URL=M, RATE_LIMIT_PER_MIN='200')
procs = [subprocess.Popen(['node', 'test/mock.js'], cwd=root, env=env), subprocess.Popen(['node', 'server.js'], cwd=root, env=env)]
shots = sys.argv[1] if len(sys.argv) > 1 else None
errors = []

def step(name): print('ok -', name, flush=True)
try:
    time.sleep(1.2)
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={'width': 1366, 'height': 850}, reduced_motion='reduce')
        page.set_default_timeout(10000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and errors.append(m.text))
        page.on('dialog', lambda d: d.accept('Renamed chat' if d.type == 'prompt' else ''))
        def shot(n):
            if shots: page.screenshot(path=f'{shots}/{n}.png')
        def text(t): expect(page.get_by_text(t).first).to_be_visible()

        page.goto(A); text('Meet your new intelligence.'); shot('01-intro')
        expect(page.get_by_role('button', name='Continue with Apple')).to_be_disabled()
        expect(page.get_by_role('button', name='Continue with Google')).to_be_enabled()
        page.goto(A + '/chat'); page.wait_for_url(A + '/login'); step('intro is public, chat is protected')
        assert page.request.get(A + '/api/me').status == 401
        assert page.request.post(A + '/api/chat', data={'message': 'x'}, headers={'origin': 'https://evil.example'}).status == 403
        step('API rejects anonymous and cross-origin requests')
        page.goto(A + '/signup'); page.get_by_label('Name').fill('Asha'); page.get_by_label('Email').fill('test@example.com'); page.get_by_label('Password (8+ characters)').fill('password123')
        page.get_by_role('button', name='Create account').click(); text('Check your email'); step('signup asks for email verification')
        page.goto(A + '/forgot'); page.get_by_label('Email').fill('test@example.com'); page.get_by_role('button', name='Send reset link').click(); text('reset link is on its way'); step('forgot password')
        page.goto(A + '/login'); page.get_by_label('Email').fill('test@example.com'); page.get_by_label('Password (8+ characters)').fill('wrongpass')
        page.get_by_role('button', name='Log in').click(); text('Invalid login credentials')
        page.get_by_label('Password (8+ characters)').fill('password123'); page.get_by_role('button', name='Log in').click()
        text('Welcome, Asha'); step('login')

        page.goto(A + '/onboarding'); page.get_by_label('Content niche').fill('street food'); page.get_by_role('button', name='Save profile').click(); text('Welcome, Asha'); step('onboarding profile')

        page.goto(A + '/chat'); page.get_by_label('Message').fill('Hello there'); page.keyboard.press('Enter')
        text('Claude mock'); expect(page.locator('.codebox .tok-k').first).to_be_visible(); assert page.locator('.md img').count() == 0
        page.get_by_role('button', name='↻ Regenerate').click(); expect(page.locator('.answers .msg')).to_have_count(1); step('chat stream, markdown, safe HTML, regenerate')
        expect(page.locator('.pop')).to_be_hidden(); expect(page.locator('.composer input[type=checkbox]').first).to_be_hidden()
        page.get_by_label('Message').fill('FAILNOW'); page.keyboard.press('Enter'); text('mock overloaded')
        page.get_by_label('Message').fill('after failure'); page.keyboard.press('Enter'); expect(page.locator('.answers .msg')).to_have_count(2)
        assert 'after failure' in page.request.get(M + '/last-ask').json()['lastAsk']; step('provider error is shown and the next question is sent')
        page.get_by_role('button', name='⇆ Compare').click(); page.get_by_label('Message').fill('Compare please'); page.get_by_role('button', name='Send').click()
        text('Gemini mock answer'); step('compare two models')
        page.locator('input[type=file]').set_input_files(files=[{'name': 'n.txt', 'mimeType': 'text/plain', 'buffer': b'notes'}]); page.get_by_role('button', name='⇆ Compare').click()
        page.get_by_label('Message').fill('Read this'); page.get_by_role('button', name='Send').click(); text('n.txt'); step('file upload')
        page.get_by_role('button', name='✎').first.click(); text('Renamed chat')
        page.get_by_placeholder('Search chats').fill('zzz'); text('No chats found.'); page.get_by_placeholder('Search chats').fill(''); step('rename and search chats')
        shot('03-chat')

        page.goto(A + '/trends'); page.get_by_role('button', name='Find trends').click(); text('Trend & topic'); text('12,345 views'); text('Source one')
        page.get_by_role('button', name='Analyse with AI').click(); text('mock why'); shot('04-trends')
        page.get_by_role('button', name='Save', exact=True).first.click(); text('Trend saved')
        page.get_by_role('button', name='Turn this trend into a viral video').first.click(); page.wait_for_url(A + '/scripts')
        assert 'mock angle' in page.get_by_label('Topic').input_value(); step('trends, analysis, handoff to scripts')
        page.get_by_role('button', name='Write script').click(); text('Mock title'); text('5 hook options'); shot('05-script')
        page.get_by_role('button', name='Honest review').click(); text('Claude mock'); step('script generation and review')

        page.goto(A + '/image'); page.get_by_label('Prompt').fill('a red kite'); page.get_by_role('button', name='Generate').click()
        expect(page.locator('img.thumb')).to_be_visible(timeout=15000); shot('06-image')
        href = page.get_by_role('link', name='Download').get_attribute('href')
        r = page.request.get(A + href); assert r.ok and r.headers['content-disposition'] == 'attachment'; step('image generation, storage, download')
        page.goto(A + '/video'); page.get_by_label('Prompt').fill('waves'); page.get_by_role('button', name='Generate').click()
        expect(page.locator('video.thumb')).to_be_visible(timeout=15000); step('video generation job and download')
        page.get_by_role('button', name='Notifications').click(); text('Your video is ready.'); step('notifications')

        page.goto(A + '/research'); page.locator('textarea').fill('What is new?'); page.get_by_role('button', name='Research', exact=True).click()
        text('Sources'); assert page.locator('a[href^="javascript"]').count() == 0
        page.get_by_placeholder('Ask a follow-up…').fill('More?'); page.get_by_role('button', name='Ask', exact=True).click(); text('More?')
        with page.expect_download() as d: page.get_by_role('button', name='Export .md').click()
        assert d.value.suggested_filename == 'research.md'; shot('07-research'); step('research, follow-up, export')

        page.goto(A + '/code'); page.get_by_role('button', name='+ New project').click(); expect(page.locator('.editor textarea')).to_be_visible()
        frame = page.frame_locator('iframe.preview'); expect(frame.get_by_text('Hello from NEXORA')).to_be_visible()
        page.get_by_placeholder('e.g. Build').fill('make a page'); page.get_by_role('button', name='Ask', exact=True).click()
        expect(page.get_by_role('button', name='Apply and save')).to_be_visible()
        assert 'Current project files' in page.request.get(M + '/last-ask').json()['lastAsk']
        msgs = [c for c in page.request.get(A + '/api/data/conversations').json() if c['mode'] == 'code']
        assert 'Current project files' not in page.request.get(A + '/api/messages?conversation=' + msgs[0]['id']).text()
        page.get_by_role('button', name='Apply and save').click()
        expect(page.frame_locator('iframe.preview').get_by_text('JS-RAN')).to_be_visible(); shot('08-build'); step('build workspace: editor, assistant, sandboxed preview')

        page.goto(A + '/dashboard'); text('Recent images'); shot('02-dashboard')
        page.goto(A + '/settings'); text('Current plan: Free'); step('dashboard and usage')

        page.set_viewport_size({'width': 390, 'height': 844})
        for path in ['dashboard', 'chat', 'trends', 'scripts', 'image', 'video', 'research', 'code', 'settings']:
            page.goto(f'{A}/{path}'); expect(page.locator('.page .head')).to_be_visible()
            w = page.evaluate('document.documentElement.scrollWidth'); assert w <= 390, f'{path} overflows: {w}'
        page.goto(A + '/chat'); shot('09-mobile')
        page.get_by_role('button', name='Open menu').click(); expect(page.locator('.side.open')).to_be_visible(); step('mobile layout on all screens')
        page.goto(A + '/settings'); page.get_by_role('button', name='Log out').click(); text('Meet your new intelligence.')
        page.goto(A + '/dashboard'); page.wait_for_url(A + '/login'); step('logout')
        page.goto(A); page.get_by_role('button', name='Preview the interface').click(); text('DEMO MODE'); step('demo mode is labelled')
        b.close()
    real = [e for e in errors if 'status of' not in e]
    assert not real, real
    print('ALL BROWSER CHECKS PASSED')
finally:
    for pr in procs: pr.kill()
