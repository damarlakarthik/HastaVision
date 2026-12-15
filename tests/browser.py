import os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM'),args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
 t=b.new_page()
 t.set_default_timeout(6500)
 t.on('pageerror',lambda e: print('ERR',e))
 t.route('https://**',lambda route:route.abort())
 for w,h in [(390,844),(1440,900)]:
  t.set_viewport_size(dict(width=w,height=h))
  for k in ['index','library','quiz','about','practice','recognize']:
   t.goto('http://127.0.0.1:8129/'+k+'.html')
   t.wait_for_timeout(180)
   print(w,k,t.evaluate('document.body.scrollWidth'))
   if k=='index':
    t.wait_for_timeout(800); assert t.evaluate("document.body.scrollWidth") <= w
   if k=='library':
    assert t.locator('#cards button').count()==28
    t.fill('input','Samdamsha');t.click('#cards button');assert t.locator('dialog img').count()==2
   if k=='quiz':
    for i in range(5):
     t.locator('.choices button').first.click();t.click('#result button')
    assert 'Rounds completed' in t.inner_text('#round')
    assert t.locator('#round .cta').count() == 5 - int(t.inner_text('#round h2')[0])
    t.click('#round button')
   if k=='practice':
    t.click('#lesson button')
    target = t.input_value('#lesson select')
    t.evaluate('''() => {
      const label = document.querySelector('#lesson option:checked').textContent;
      for (let i=0; i<4; i++) document.dispatchEvent(new CustomEvent('prediction', {detail:{label,p:.8,live:true}}));
    }''')
    t.reload()
    t.wait_for_selector('#lesson select')
    assert t.input_value('#lesson select') == target
    assert t.inner_text('#completed').startswith('1 of')
    t.once('dialog', lambda dialog: dialog.accept())
    t.click('#reset')
    assert t.inner_text('#completed').startswith('0 of')
    t.click('#tab-upload');t.set_input_files('#file','static/photos/1.webp');t.wait_for_selector('#resultBody');print(t.inner_text('#name'),t.inner_text('#feedback'))
   if k=='recognize':
    t.click('#tab-upload')
    t.wait_for_selector('#samples button')
    assert t.locator('#samples button').count() == 3
    for sample in t.locator('#samples button').all():
     with t.expect_response('**/api/predict'):
      sample.click()
     t.wait_for_selector('#resultBody')
     assert t.inner_text('#name') == sample.inner_text().strip()
    assert t.evaluate('document.body.scrollWidth') <= w
    t.click('#tab-live')
    t.click('#camBtn');t.wait_for_timeout(1150);print(t.inner_text('#camBtn'));t.click('#camBtn')
 b.close()
