from playwright.sync_api import sync_playwright
import subprocess,time,urllib.request,os
base='http://127.0.0.1:3137'
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
env={**os.environ,'AIR_GRID_MODE':'MOCK'}
for k in ['AIR_GRID_LOCAL_SUPABASE_URL','AIR_GRID_LOCAL_SUPABASE_PUBLISHABLE_KEY','AIR_GRID_PERSISTENT_MOCK']:env.pop(k,None)
server=subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3137'],env=env,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 for i in range(20):
  try:opener.open(base,timeout=.5).close();break
  except OSError:time.sleep(.3)
 else:raise RuntimeError('QA server unavailable')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
  page=browser.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,device_scale_factor=1)
  errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(base+'/?ref=A1B2C3D4E5F6')
  page.get_by_label('추천코드 (필수)').wait_for();assert page.get_by_label('추천코드 (필수)').input_value()=='A1B2C3D4E5F6'
  page.get_by_role('button',name='로그인으로 돌아가기').click()
  page.get_by_role('button',name='controller',exact=True).click();page.get_by_role('button',name='로그인',exact=True).click()
  page.get_by_role('heading',name='회원 관리').wait_for()
  page.locator('.nav button').filter(has_text='조직도').click()
  page.get_by_role('heading',name='추천 조직도').wait_for();page.locator('.org-root').wait_for();assert page.locator('.referral-code strong').inner_text()
  page.get_by_role('button',name='전체화면',exact=True).click();assert page.locator('.org-fullscreen').count()==1
  page.get_by_role('button',name='닫기',exact=True).click();assert page.locator('.org-fullscreen').count()==0
  assert page.evaluate("getComputedStyle(document.querySelector('.nav')).position")=='fixed'
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
  assert not errors,errors
  browser.close()
  print('R7 mobile browser PASS: code prefill, admin, organization, fullscreen, fixed navigation, no horizontal body overflow')
finally:
 server.terminate();server.wait(timeout=10)
