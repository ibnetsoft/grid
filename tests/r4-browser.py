from playwright.sync_api import sync_playwright
from pathlib import Path
import subprocess, time, urllib.request
base='http://127.0.0.1:3122'
try:
 urllib.request.urlopen(base,timeout=1)
 raise RuntimeError('QA port in use')
except OSError: pass
server=subprocess.Popen(['node','node_modules/next/dist/bin/next','start','-H','127.0.0.1','-p','3122'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
try:
 for i in range(40):
  try: urllib.request.urlopen(base,timeout=1);break
  except OSError: time.sleep(.5)
 else: raise RuntimeError('QA server unavailable')
 with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
  page=browser.new_page(viewport={'width':1280,'height':800});errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto(base);page.get_by_role('button',name='회원가입',exact=True).click();page.get_by_role('heading',name='회원가입',exact=True).wait_for();page.get_by_label('비밀번호 확인',exact=True).wait_for()
  page.get_by_role('button',name='로그인으로 돌아가기').click();page.get_by_role('button',name='비밀번호 찾기',exact=True).click();page.get_by_role('heading',name='비밀번호 찾기',exact=True).wait_for();page.get_by_role('button',name='로그인으로 돌아가기').click()
  page.get_by_role('button',name='demo-a',exact=True).click();page.get_by_role('button',name='로그인',exact=True).click();page.get_by_role('heading',name='Futures Grid',exact=True).wait_for()
  page.get_by_role('button',name='마이페이지',exact=False).click();page.get_by_role('heading',name='마이페이지 설정').wait_for();page.get_by_text('14.39.52.22',exact=True).wait_for()
  assert page.get_by_role('button',name='API 정보 저장',exact=True).is_disabled()
  for check in page.get_by_role('checkbox').all(): check.check()
  page.get_by_label('API Key',exact=True).fill('FAKE-DEMO-API-KEY');page.get_by_label('Secret Key',exact=True).fill('FAKE-DEMO-SECRET');page.get_by_label('Passphrase',exact=True).fill('FAKE-DEMO-PASSPHRASE')
  page.get_by_role('button',name='API 정보 저장',exact=True).click();page.get_by_text('암호화 저장 완료',exact=False).wait_for();assert page.get_by_label('Secret Key',exact=True).input_value()==''
  page.get_by_role('button',name='로그아웃',exact=True).click();page.get_by_role('button',name='demo-b',exact=True).click();page.get_by_role('button',name='로그인',exact=True).click();page.get_by_role('button',name='마이페이지',exact=False).click();page.get_by_text('미등록',exact=True).wait_for()
  page.get_by_role('button',name='로그아웃',exact=True).click();page.get_by_role('button',name='demo-a',exact=True).click();page.get_by_role('button',name='로그인',exact=True).click();page.get_by_role('button',name='마이페이지',exact=False).click();page.get_by_text('저장됨 · 미검증',exact=True).wait_for();page.once('dialog',lambda d:d.accept());page.get_by_role('button',name='저장 정보 삭제').click();page.get_by_text('저장 정보 삭제 완료').wait_for()
  assert not errors, errors
  print('R4 browser PASS signup/reset navigation, permission gating, save, clear, owner isolation, delete, JS errors 0')
  browser.close()
finally:
 server.terminate();server.wait(timeout=10)
