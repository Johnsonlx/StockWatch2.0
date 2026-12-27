"""Bedienung und Darstellung in WebKit (Technik hinter Safari) gegen den laufenden Teststack auf Port 54330.

Ubuntu: apt install webkit2gtk-driver libwebkit2gtk-4.1-0 xvfb; pip install selenium
Start:  VITE_SUPABASE_URL=http://127.0.0.1:54330 VITE_SUPABASE_KEY=sb_publishable_test npx vite build --outDir dist-test
        node tests/stack/server.ts &   dann   xvfb-run -a -s "-screen 0 2000x1500x24" python3 tests/webkit/pruefung.py
"""
import os, time, json, traceback
from selenium import webdriver
from selenium.webdriver.webkitgtk.options import Options
from selenium.webdriver.webkitgtk.service import Service
def start():
    o = Options(); o.binary_location = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'; o.add_argument('--automation')
    return webdriver.WebKitGTK(options=o, service=Service('/usr/bin/WebKitWebDriver'))
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait as W
OUT=os.environ.get('OUT','/tmp'); U='http://127.0.0.1:54330/'; d=start(); d.set_window_rect(0,0,1500,1250); bad=[]
def frame(w,h):
    d.switch_to.default_content(); d.get(U+'icon.svg'); d.get(U); time.sleep(.5)
    d.execute_script("document.body.innerHTML='<iframe id=f src=\"/\" style=\"border:0;width:%dpx;height:%dpx\"></iframe>';document.body.style.margin=0"%(w,h)); d.switch_to.frame(d.find_element(By.ID,'f'))
def X(t,p='button'): return W(d,12).until(lambda d: next((e for e in d.find_elements(By.CSS_SELECTOR,p) if t in (e.get_attribute('textContent') or '') or t==(e.get_attribute('aria-label') or '')),None))
def C(e):
    W(d,15).until(lambda d: not d.find_elements(By.CSS_SELECTOR,'.toast')); d.execute_script("arguments[0].scrollIntoView({block:'center'})",e); time.sleep(.2); e.click()
def ok(n,c,x=''):
    print('OK ' if c else 'BAD',n,x if not c else ''); 
    if not c: bad.append(n)
def has(t): 
    try: W(d,12).until(lambda d: t in d.execute_script('return document.body.innerText')); return True
    except Exception: return False
def shot(n): d.switch_to.default_content(); d.save_screenshot(f'{OUT}/{n}.png'); d.switch_to.frame(d.find_element(By.ID,'f'))
CHK="""const w=document.documentElement.clientWidth,l=[...document.querySelectorAll('nav[aria-label=Hauptnavigation] :is(a,button)')].filter(e=>e.offsetParent).map(e=>{const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return r.left>=0&&r.right<=w+.5&&r.top>=0&&r.bottom<=innerHeight&&!!h&&e.contains(h)});
return {over:document.documentElement.scrollWidth-w,tabs:l.filter(Boolean).length,who:[...document.querySelectorAll('main *')].filter(e=>e.getBoundingClientRect().right>w+1&&!e.closest('.scroll,.subnav,.switch,svg')).slice(0,3).map(e=>e.tagName+'.'+e.className)}"""
try:
    frame(390,844); has('Anmelden'); C(X('Konto anlegen')); mail=f'wk{int(time.time())}@test.de'
    d.find_element(By.CSS_SELECTOR,'input[type=email]').send_keys(mail); d.find_element(By.CSS_SELECTOR,'input[type=password]').send_keys('ein-langes-passwort'); C(X('Konto anlegen')); ok('Konto anlegen und anmelden',has('Noch keine Buchungen'))
    C(X('Buchung erfassen')); time.sleep(.4); dl=d.find_element(By.TAG_NAME,'dialog'); r=d.execute_script("const r=arguments[0].getBoundingClientRect();return [r.left,r.right,r.bottom,innerWidth,innerHeight]",dl); ok('Dialog im Bild',r[0]>=0 and r[1]<=r[3]+.5 and r[2]<=r[4]+.5,r)
    c=dl.find_element(By.CSS_SELECTOR,'[role=combobox]'); c.send_keys('SAP'); W(d,12).until(lambda d: 'SAP SE' in dl.get_attribute('textContent')); next(e for e in dl.find_elements(By.CSS_SELECTOR,'[role=option]') if 'SAP SE' in e.get_attribute('textContent')).click(); time.sleep(1)
    f=lambda l: dl.find_element(By.XPATH,f".//label[normalize-space()='{l}']/../*[self::input or self::select]")
    f('Stück').send_keys('10'); f('Kurs je Stück').send_keys('100'); d.execute_script("const e=document.querySelector('dialog input[type=date]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'2026-01-05');e.dispatchEvent(new Event('input',{bubbles:true}))"); time.sleep(.3); shot('dialog'); C(X('Kauf buchen')); ok('Kauf buchen',has('2.000,00'),d.execute_script('return document.body.innerText')[:400])
    T=d.execute_script("const r=document.querySelector('.toasts').getBoundingClientRect();return [r.top,r.bottom,r.height,document.querySelector('.toasts').innerText]"); shot('toast'); ok('Meldung klein und unten',0<T[2]<120 and T[0]>500,T)
    for t,h in [('Portfolio','Positionen'),('Charts','Kursverlauf'),('Watchlist','Watchlist'),('Dashboard','Depotwert')]: C(X(t,'nav[aria-label=Hauptnavigation] a')); ok('Reiter '+t,has(h))
    for t,h in [('Trades','Trades'),('Buchungen','importieren')]: C(X('Mehr','.more-tab')); time.sleep(.4); C(X(t,'dialog a')); ok('Mehr, '+t,has(h) and not d.find_elements(By.TAG_NAME,'dialog'))
    TH='return document.documentElement.dataset.theme'; a=d.execute_script(TH); C(next(e for e in d.find_elements(By.CSS_SELECTOR,'.tools button') if 'Design' in e.get_attribute('aria-label'))); time.sleep(.6); b=d.execute_script(TH); ok('Design umschalten',a!=b,[a,b]); shot('dunkel'); C(next(e for e in d.find_elements(By.CSS_SELECTOR,'.tools button') if 'Design' in e.get_attribute('aria-label'))); time.sleep(.6)
    C(X('Charts','nav[aria-label=Hauptnavigation] a')); W(d,12).until(lambda d: d.find_elements(By.CSS_SELECTOR,'.value-line')); ok('Chart gezeichnet',True)
    for r_ in ['1T','1W','Max']: C(X(r_,'.ranges button')); time.sleep(.4); ok('Zeitraum '+r_,len(d.find_elements(By.CSS_SELECTOR,'.value-line'))==1)
    d.find_element(By.CSS_SELECTOR,'.plot').click(); ok('Kursniveau markieren',has('Markiert')); C(X('Alarm bei')); time.sleep(.5); C(X('Alarm speichern')); ok('Alarm aus dem Chart',has('Alarm angelegt'))
    C(X('Beträge ausblenden')); C(X('Dashboard','nav[aria-label=Hauptnavigation] a')); ok('Privatmodus',has('••••••')); C(X('Beträge ausblenden'))
    C(X('Marktvergleich')); ok('Marktvergleich',has('Prozentpunkte'))
    import urllib.request
    for y,nm,c,q in [('BMW.DE','Donaudampfschifffahrtsgesellschaftsaktien Vorzugsaktien','EUR',100000),('NVDA','Vanguard FTSE All-World UCITS ETF USD Accumulation','USD',1234.5678)]:
        urllib.request.urlopen(urllib.request.Request(U+'__sql',json.dumps({'sql':f"with u as (select id from auth.users where email='{mail}'), s as (insert into public.securities (user_id,symbol,name,currency,buy_target,sell_target,watched) select id,'{y}','{nm}','{c}',75,85,true from u returning id,user_id) insert into public.transactions (id,user_id,security_id,kind,trade_date,quantity,price,currency,fx_rate) select gen_random_uuid(),user_id,id,'buy','2024-05-06',{q},81.5,'{c}',{1 if c=='EUR' else 1.1} from s"}).encode(),{'Content-Type':'application/json'}))
    for w,h in [(280,653),(320,568),(375,667),(390,844),(430,932),(568,320),(844,390),(744,1133),(820,1180),(1180,820),(1440,900)]:
        frame(w,h); has('Donaudampf')
        for p in ['','portfolio','charts/BMW.DE','auswertung','auswertung/dividenden','auswertung/freibetrag','watchlist','watchlist/alarme','buchungen','import','einstellungen']:
            d.execute_script("location.hash='#/'+arguments[0];scrollTo(0,0)",p); time.sleep(.35); q=d.execute_script(CHK)
            if q['over']>0 or q['who'] or q['tabs']!=(11 if w>1024 else 5): ok(f'{w}x{h} /{p}',False,json.dumps(q))
            if w in (390,844) and p in ('','portfolio','charts/BMW.DE'): time.sleep(.6); shot(f'w{w}-{p[:6]}')
        print('geprüft',w,h)
except Exception: traceback.print_exc(); bad.append('Abbruch'); shot('err')
print('ERGEBNIS',len(bad),bad); d.quit()
