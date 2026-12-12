import os
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('JT_TEST_CHROMIUM'),args=['--disable-background-networking'])
 page=b.new_page()
 page.route('**/*',lambda r:r.continue_() if r.request.url.startswith('http://127.0.0.1:56229/') else r.abort())
 page.goto('http://127.0.0.1:56229/admin/rewards')
 page.set_default_timeout(3000)
 page.get_by_label('Quote code').fill('TEST01')
 page.get_by_text('Check balance').click()
 page.get_by_text('Balance $0.00',exact=False).wait_for()
 page.get_by_label('Start').fill('2027-02-01')
 page.get_by_label('End').fill('2027-02-05')
 page.get_by_text('Schedule',exact=True).click()
 page.get_by_text('2027-02-01 through 2027-02-05').wait_for()
 page.get_by_text('Count potential recipients').click()
 page.get_by_text('No email sent.',exact=False).wait_for()
 print('Browser lookup, scheduling and preview passed')
 b.close()
