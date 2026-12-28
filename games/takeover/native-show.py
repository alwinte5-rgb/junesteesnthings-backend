import json,time,os,secrets,tempfile,subprocess
from playwright.sync_api import sync_playwright
url="https://jtees.test"
server=subprocess.Popen(['node','native-test.cjs'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
game=None
def read():return game
def route(r,kind):
 global game
 q=r.request
 server.stdin.write(json.dumps(dict(method=q.method,path=q.url[len(url):],headers=q.headers,body=q.post_data_json,kind=kind))+'\n')
 server.stdin.flush()
 result=json.loads(server.stdout.readline())
 game=result.pop('state',None)
 r.fulfill(**result)
def click(p,t):p.get_by_role('button',name=t,exact=True).click(timeout=5000)
try:
 with sync_playwright() as w:
  b=w.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox'])
  host,*players=[b.new_context(viewport={'width':x,'height':y}).new_page() for x,y in [(1280,720),(390,844),(360,800)]]
  errors=[]
  for p in [host]+players:
   p.on('pageerror',lambda e:errors.append(str(e)))
   p.set_default_timeout(6000)
  host.route("**/*",lambda r:route(r,"owner"))
  for p in players:p.route("**/*",lambda r:route(r,"staff"))
  assert players[0].goto(url+'/admin/games').status==403
  assert players[1].goto(url+'/games/state').status==401
  host.goto(url+'/admin/games')
  host.fill('#p1','Alpha');host.fill('#p2','Beta');host.fill('#cap','25.07')
  click(host,'Create private event')
  host.wait_for_selector('#meet');click(host,'Meet view')
  assert not host.locator('#invites').is_visible()
  for p,u in zip(players,read()['players']):
   p.goto(url+'/games#invite='+u['token'])
   p.wait_for_selector('#room')
   assert p.url==url+'/games' and not p.locator('#meet').is_visible()
   data=p.evaluate('state')
   assert 'invites' not in data and data['choices']==None and data['answer']==None and 'deck' not in data
  for i,q in enumerate(read()['deck']):
   click(host,'Start challenge')
   if i==8:
    players[1].reload();host.reload();click(host,'Meet view')
    for j in range(4):players[j%2].locator('.gift:enabled').first.click()
   elif q[0] in ['pattern','flash','target']:
    for p in players:p.wait_for_selector('body[data-phase=open]',timeout=11000)
    if q[0]=='pattern':
     for p in players:
      assert p.evaluate('state.code===undefined')
      for digit in q[4]:click(p,digit)
      click(p,'Lock sequence')
    if q[0]=='flash':
     for p in players:p.locator('#buzzer.go').click(timeout=10000)
    if q[0]=='target':
     for p in players:p.locator('.tile.hit:enabled').click()
     host.wait_for_selector('body[data-phase=locked]',timeout=24000)
     assert sum(t['hits'] for t in read()['taps'])>=1
    click(host,'Reveal answers')
   else:
    if len(q)>6 and q[6]=="memory":time.sleep(12)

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
   print(i,q[0],g['phase'],sum(p['bank'] for p in g['players']),flush=True)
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
