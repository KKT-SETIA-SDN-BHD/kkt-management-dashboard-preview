from playwright.sync_api import sync_playwright
from pathlib import Path
import json
st=[dict(period_start='2000-0'+str(i)+'-01',period_end='2000-0'+str(i)+'-28',transaction_count=1,opening_balance='0.00',closing_balance='1.00',deposits='1.00',withdrawals='0.00') for i in [2,1]]
def handle(r):
 url=r.request.url
 if url.startswith('https://local.test/'):
  path=url.split('/')[-1].split('?')[0]
  if path in ['index.html','dashboard-live-v3.mjs','styles.css']:return r.fulfill(path=path,content_type={'mjs':'text/javascript','html':'text/html','css':'text/css'}[path.split('.')[-1]])
 if url.endswith('/accounting'):
  return r.fulfill(json=dict(items=[],asOf='2026-12-29T01:00:00Z',source='verified',scope='verified_archive_metadata_only',hlbStatements=st,payables=[],snapshot=None),headers={'Access-Control-Allow-Origin':'*'})
 r.fulfill(status=403,headers={'Access-Control-Allow-Origin':'*'})
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome')
 for width in [360,1280]:
  t=b.new_page(viewport=dict(width=width,height=850))
  t.set_default_timeout(2500)
  errors=[]
  t.on('pageerror',lambda e:errors.append(str(e)))
  t.route('**/*',handle)
  t.goto('https://local.test/index.html')
  print(width,errors,t.locator('#ken-title').inner_text())
  assert not t.locator('.financial a').count()
  t.locator('#theme').click()
  assert t.locator('html').get_attribute('data-mode')=='dark'
  t.locator('#language').select_option('zh')
  assert t.locator('#ken-title').inner_text()=='管理概览'
  t.locator('#language').select_option('ms')
  assert t.locator('#ken-title').inner_text()=='Ringkasan eksekutif'
  t.locator('#language').select_option('en')
  t.evaluate("sessionStorage.setItem('kkt-management-access-v1','local-test')")
  t.reload()
  t.locator('.financial a').first.wait_for()
  assert t.locator('.financial a').count()==3
  assert '28/02/2000' in t.locator('.financial').inner_text()
  assert t.locator('.financial strong').all_text_contents()[1:]==['Unknown','Unknown']
  assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
  t.locator('.financial a').first.click()
  t.locator('#accounting select').select_option('2000-02-28')
  assert t.locator('#accounting .finance-record:visible').count()==1
  assert not errors and t.evaluate('document.documentElement.scrollWidth<=innerWidth')
  t.close()
 b.close()
