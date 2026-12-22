from playwright.sync_api import sync_playwright
import subprocess,time,urllib.request,os
base='http://127.0.0.1:3138';opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
env={**os.environ,'AIR_GRID_MODE':'MOCK'}
for k in ['AIR_GRID_LOCAL_SUPABASE_URL','AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY','AIR_GRID_PERSISTENT_MOCK']:env.pop(k,None)
server=subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3138'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 for i in range(25):
  try:opener.open(base,timeout=.5).close();break
  except OSError:time.sleep(.3)
 else:raise RuntimeError('QA server unavailable')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
  page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.on('dialog',lambda d:d.accept())
  def login(account):
   page.get_by_role('button',name=account,exact=True).click();page.get_by_role('button',name='로그인',exact=True).click()
  page.goto(base);login('controller');page.get_by_role('heading',name='회원 관리').wait_for()
  page.get_by_role('button',name='봇 시작 demo-a@airgrid.local',exact=True).click()
  page.get_by_role('heading',name='개별 봇 관리').wait_for()
  page.get_by_label('Grid 개수',exact=True).fill('14');page.get_by_label('투자금 (USDT)',exact=True).fill('250');page.get_by_role('button',name='▶ 저장하고 시작',exact=True).click()
  page.get_by_role('button',name='봇 관리 demo-a@airgrid.local',exact=True).wait_for()
  page.get_by_role('button',name='봇 시작 demo-b@airgrid.local',exact=True).wait_for()
  page.get_by_role('button',name='로그아웃',exact=True).click();login('demo-a')
  page.get_by_role('heading',name='현재 실행 전략').wait_for();assert page.get_by_label('투자금 (USDT)',exact=True).input_value()=='250';assert page.get_by_label('투자금 (USDT)',exact=True).is_disabled()
  page.get_by_role('button',name='로그아웃',exact=True).click();login('controller')
  page.get_by_role('button',name='봇 관리 demo-a@airgrid.local',exact=True).click();page.get_by_role('button',name='■ 이 회원 봇 종료 (Mock)',exact=True).click()
  page.get_by_role('button',name='봇 시작 demo-a@airgrid.local',exact=True).wait_for()
  assert not errors,errors;browser.close()
  print('R8 mobile browser PASS: individual play, config+amount, own dashboard, isolation, stop')
finally:
 server.terminate();server.wait(timeout=10)
