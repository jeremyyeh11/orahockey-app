const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

test('add to home screen page is public, titled and covers iPhone and Android', () => {
  const page = read('app/add-to-home-screen/page.tsx')
  assert.match(page, /export const metadata: Metadata = \{ title: 'Add to home screen' \}/)
  assert.match(page, /title="iPhone & iPad" browser="Safari"/)
  assert.match(page, /title="Android" browser="Chrome"/)
  // The middleware only guards the app areas, so the page opens before sign-in
  const matcher = read('middleware.ts').match(/matcher: \[([^\]]*)\]/)[1]
  assert.doesNotMatch(matcher, /add-to-home-screen/)
  assert.match(matcher, /'\/dashboard\/:path\*'/)
})

test('add to home screen is linked from login, Profile and the Home banner', () => {
  assert.match(read('app/login/page.tsx'), /href="\/add-to-home-screen"/)
  assert.match(read('components/MyProfile.tsx'), /href="\/add-to-home-screen"/)
  assert.match(read('components/HomeView.tsx'), /<HomeScreenBanner \/>/)
  const banner = read('components/HomeScreenBanner.tsx')
  assert.match(banner, /href="\/add-to-home-screen"/)
  assert.match(banner, /isStandalone\(\)/, 'hidden once opened from the home screen')
  assert.match(banner, /localStorage\.setItem\(DISMISSED_KEY/, 'dismissal sticks on this device')
})
