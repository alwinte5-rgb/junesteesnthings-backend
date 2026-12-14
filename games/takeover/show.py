import json,time,os,secrets,tempfile,subprocess
from playwright.sync_api import sync_playwright
url='http://127.0.0.1:3281'
test_token=secrets.token_hex(32)
key=secrets.token_hex(32)
tmp=tempfile.TemporaryDirectory()
def start():
 p=subprocess.Popen(['node','adapter.mjs'],stdin=subprocess.PIPE,env=dict(os.environ,HOST_KEY=key,DATA_DIR=tmp.name))
 p.stdin.write(test_token.encode());p.stdin.close()
 time.sleep(1.3)
 return p
server=start()
def read():return json.load(open(tmp.name+'/event.json'))
def click(p,t):p.get_by_role('button',name=t,exact=True).click(timeout=5000)
try:
 with sync_playwright() as w:
  b=w.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox'])
  host,*players=[b.new_context(extra_http_headers={'x-test-token':test_token},viewport={'width':x,'height':y}).new_page() for x,y in [(1280,720),(390,844),(360,800)]]
  errors=[]
  for p in [host]+players:
   p.on('pageerror',lambda e:errors.append(str(e)))
   p.set_default_timeout(6000)
  host.goto(url)
  host.fill('#key',key)
  click(host,'Enter game room')
  host.fill('#p1','Alpha');host.fill('#p2','Beta');host.fill('#cap','25.07')
  click(host,'Create private event')
  host.wait_for_selector('#meet');click(host,'Meet view')
  assert not host.locator('#invites').is_visible()
  for p,u in zip(players,read()['players']):
   p.goto(url+'/#invite='+u['token'])
   p.wait_for_selector('#room')
   assert p.url==url+'/' and not p.locator('#meet').is_visible()
   data=host.request.get(url+'/api/state',headers={'Authorization':'Bearer '+u['token']}).json()
   assert 'invites' not in data and data['choices']==None and data['answer']==None and 'deck' not in data
  assert host.request.get(url+'/api/state').status==401
  for i,q in enumerate(read()['deck']):
   click(host,'Start challenge')
   if i==8:
    for j in range(4):players[j%2].locator('.gift:enabled').first.click()
   else:
    if i==10:time.sleep(12)
    if i==2:
     server.terminate();server.wait();server=start();players[1].reload()
    for j,p in enumerate(players):
     if q[0]=='trivia':
      p.locator('.choice').nth((q[4]+(j if i==9 else 0))%4).click()
     else:
      p.fill('#answers input',str(q[4]));click(p,'Lock in answer')
    click(host,'Reveal answers')
   host.wait_for_selector('body[data-phase=revealed]')
   g=read()
   if g['eligible']!=None:
    players[g['eligible']].locator('#controls button').first.click()
   print(i,g['phase'],sum(p['bank'] for p in g['players']),flush=True)
   click(host,'Next challenge →' if i<12 else 'Finalize prize banks')
  host.wait_for_selector('body[data-phase=final]')
  assert sum(p['bank'] for p in read()['players'])==2507
  for p in players:
   p.wait_for_selector('body[data-phase=final]')
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  assert not errors,errors
  print('PASS')
finally:
 server.terminate();server.wait()
