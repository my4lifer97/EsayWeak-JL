// The app's main ways, tried on its web build with made-up data (../expo-preview/server.js).
// node flows.js <folder of a web build>
const assert = require('assert'), path = require('path'), { spawn } = require('child_process')
const { chromium } = require('playwright')
const PORT = 4400, // EXPO_PUBLIC_API_URL of the build
   AT = `http://localhost:${PORT}`
const CUSTOMER = { customerLang: 'EN', customerToken: 'x', customerUser: JSON.stringify({ id: '1', name: 'Dana', familyName: 'Levi', phone: '+972500000009' }) }
const OWNER = { lang: 'EN', token: 'x', user: JSON.stringify({ id: '1', name: 'Cedar', email: 'c@example.com', slug: 'cedar' }) }

const TESTS = {
  'a customer signs in with a code': [{ customerLang: 'EN' }, async (p, sent) => {
    await p.goto(`${AT}/login`)
    await p.locator('input').first().fill('0500000009')
    await button(p, 'Send Code').click()
    await p.locator('[autocomplete=one-time-code]').waitFor()
    await p.locator('[autocomplete=one-time-code]').fill('123456')
    await sent('POST', /auth\/verify$/, () => button(p, 'Verify').click())
    await p.getByText('Quick book').first().waitFor()
  }],
  'a customer books the first free time': [CUSTOMER, async (p, sent) => {
    await p.goto(`${AT}/account/quick`)
    await p.getByText('First free time').first().click()
    await p.getByText('You can cancel or move it until 1 day before.').waitFor()
    const body = await sent('POST', /\/appointments$/, () => button(p, 'Confirm').click())
    assert(body.itemId && /^\d{4}-\d\d-\d\d$/.test(body.date) && /^\d\d:\d\d$/.test(body.startTime), JSON.stringify(body))
    await p.getByText('View the booking').waitFor()
  }],
  'a customer cancels a booking': [CUSTOMER, async (p, sent) => {
    await p.goto(`${AT}/account/bookings/m1`)
    await button(p, 'Cancel Appointment').click()
    await sent('POST', /appointments\/m1\/cancel$/, () => button(p, 'Yes').click())
  }],
  'nothing to cancel or move with when it is too late': [CUSTOMER, async (p) => {
    await p.goto(`${AT}/account/bookings/m2`)
    await p.getByText('It can no longer be cancelled or moved here').waitFor()
    assert.equal(await button(p, 'Cancel Appointment').count(), 0)
    assert.equal(await button(p, 'Move booking').count(), 0)
  }],
  'the owner marks a customer who did not come, and takes it back': [OWNER, async (p, sent) => {
    await p.goto(`${AT}/admin/appointments/t3`)
    assert.deepEqual(await sent('PUT', /t3\/no-show$/, () => button(p, 'Mark: did not come').click()), { noShow: true })
    assert.deepEqual(await sent('PUT', /t3\/no-show$/, () => button(p, 'Remove the mark').click()), { noShow: false })
    await button(p, 'Mark: did not come').waitFor()
  }],
  'the owner writes a private note': [OWNER, async (p, sent) => {
    await p.goto(`${AT}/admin/customers/c9`)
    await p.locator('textarea').fill('Likes it short')
    assert.deepEqual(await sent('PUT', /customers\/c9\/notes$/, () => button(p, 'Save Note').click()), { notes: 'Likes it short' })
  }],
  'the owner sets the latest time to cancel, and removes it': [OWNER, async (p, sent) => {
    await p.goto(`${AT}/admin/settings/booking`)
    await button(p, '1 day').click()
    assert.deepEqual(await sent('PATCH', /admin\/settings$/, () => button(p, 'Save').click()), { cancelHoursBefore: 24 })
    await p.goto(`${AT}/admin/settings/booking`)
    await button(p, 'Until it starts').click()
    assert.deepEqual(await sent('PATCH', /admin\/settings$/, () => button(p, 'Save').click()), { cancelHoursBefore: null })
  }],
  'a comment notification opens the comments, once': [OWNER, async (p) => {
    await p.goto(`${AT}/admin/notifications`)
    await p.locator('[role=button]').filter({ hasText: 'תגובה חדשה' }).click()
    await p.getByText('Comments', { exact: true }).waitFor()
    await p.getByText('איזה יופי').last().waitFor()
    assert(!p.url().includes('comments='), p.url())
  }],
  'the monthly summary goes back a month': [OWNER, async (p) => {
    await p.goto(`${AT}/admin/summary`)
    await p.getByText('46', { exact: true }).waitFor()
    await p.getByLabel('Previous month').click()
    await p.getByText('38', { exact: true }).waitFor()
  }],
}
const button = (p, text) => p.locator('[role=button],button').filter({ hasText: new RegExp(`^${text}`) }).last()

async function main() {
  const server = spawn(process.execPath, [path.join(__dirname, '../expo-preview/server.js'), String(PORT), path.resolve(process.argv[2])], { stdio: 'ignore' })
  // The owner's screens follow the business's language.
  for (let i = 0; ; i++) {
    try { await fetch(`${AT}/api/admin/settings`, { method: 'PATCH', body: '{"language":"EN"}' }); break } catch (e) { if (i > 50) throw e; await new Promise((r) => setTimeout(r, 100)) }
  }
  const browser = await chromium.launch()
  let failed = 0
  try {
    for (const [name, [stored, run]] of Object.entries(TESTS)) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
      await context.addInitScript((all) => { for (const [k, v] of Object.entries(all)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v) }, stored)
      const page = await context.newPage(), broken = []
      page.setDefaultTimeout(10_000)
      page.on('pageerror', (e) => broken.push(e.message))
      // Does something, and gives what the app sent to the server for it.
      const sent = async (method, url, act) => {
        const [request] = await Promise.all([page.waitForRequest((r) => r.method() === method && url.test(new URL(r.url()).pathname)), act()])
        return request.postDataJSON()
      }
      try { await run(page, sent); assert.deepEqual(broken, []); console.log(`ok    ${name}`) }
      catch (e) { failed++; console.log(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}`); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${failed}.png` }) }
      await context.close()
    }
  } finally { await browser.close(); server.kill() }
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
