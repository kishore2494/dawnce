// Tamil and English for the parent app and the trial form.
//
//   t('key', { name: 'Asha' })  -> text in the current language, {name} filled in
//   lang()                      -> 'en' or 'ta'
//   setLang('ta')               -> remember the choice (localStorage 'dawnce-lang') and reload
//
// Only pages that call useLang() follow the stored choice: the parent app and the
// trial form do; the coach portal does not, so it stays in English even when a
// parent picked Tamil in the same browser (the portal shares lib/ files with the app).
//
// To add a string: add the key to `en` (the English exactly as it should show) and
// to `ta`. A key missing from `ta` falls back to English; a key missing from both
// shows the key itself, so a typo is easy to spot.

const KEY = 'dawnce-lang';
let active = false;

function stored() {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'ta') return v;
  } catch { /* storage blocked */ }
  return /^ta\b/i.test(navigator.language || '') ? 'ta' : 'en';
}

/** Call once on pages parents or visitors see. Turns on the stored language and the switch. */
export function useLang() {
  if (active) return;
  active = true;
  document.documentElement.lang = lang();
  document.addEventListener('click', e => {
    if (e.target.closest('[data-lang-switch]')) setLang(lang() === 'ta' ? 'en' : 'ta');
  });
}

export const lang = () => (active ? stored() : 'en');
export const locale = () => (lang() === 'ta' ? 'ta-IN' : 'en-IN');

export function setLang(l) {
  try { localStorage.setItem(KEY, l === 'ta' ? 'ta' : 'en'); } catch { /* storage blocked */ }
  location.reload();
}

/** Text for a key in a given language, with {placeholders} filled in. */
export function tIn(l, key, vars) {
  const s = (l === 'ta' ? ta[key] : undefined) ?? en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}
export const t = (key, vars) => tIn(lang(), key, vars);

/** The "தமிழ் / English" button. Tapping it switches to the other language. */
export const langSwitch = (cls = '') =>
  `<button type="button" class="lang-switch ${cls}" data-lang-switch>தமிழ் / English</button>`;

export const en = {
  // shared
  'loading': 'Loading…',
  'signOut': 'Sign out',
  'cancel': 'Cancel',
  'send': 'Send',
  'close': 'Close',
  'email': 'Email',
  'parentName': "Parent's name",
  'waNumber': 'WhatsApp number',
  'minutes': '{n} min',
  'hoursMinutes': '{h}h {m}m',
  'mode.online': 'Online',
  'mode.studio': 'In studio',
  'badge.silver': 'Silver',
  'badge.gold': 'Gold',
  'badge.platinum': 'Platinum',
  'days.every': 'Every day',
  'day.0': 'Sun', 'day.1': 'Mon', 'day.2': 'Tue', 'day.3': 'Wed', 'day.4': 'Thu', 'day.5': 'Fri', 'day.6': 'Sat',
  'dayInitial.0': 'S', 'dayInitial.1': 'M', 'dayInitial.2': 'T', 'dayInitial.3': 'W', 'dayInitial.4': 'T', 'dayInitial.5': 'F', 'dayInitial.6': 'S',

  // demo bar and sign-in (lib/ui.js)
  'demo.bar': 'Demo · sample data on this device',
  'demo.reset': 'Reset',
  'demo.exit': 'Exit',
  'auth.tagCoach': 'Coach portal',
  'auth.tag': 'Morning dance, every day',
  'auth.consent': "I am the parent or guardian. I agree that the coach sees my child's practice videos and class attendance, only to teach and give feedback.",
  'auth.mediaOpt': "Optional: Locker Tamizh may share my child's clips in its posts.",
  'auth.password': 'Password',
  'auth.create': 'Create account',
  'auth.signIn': 'Sign in',
  'auth.have': 'Have an account?',
  'auth.new': 'New to Dawnce?',
  'auth.createLink': 'Create an account',
  'auth.forgot': 'Forgot password?',
  'auth.tryNoPw': 'Try the demo without a password',
  'auth.tryCoach': 'Try as coach',
  'auth.tryParent': 'Try as parent',
  'auth.seeDemo': 'See a demo with sample data',
  'auth.typeEmail': 'Type your email first, then tap "Forgot password?".',
  'auth.resetSent': 'Reset link sent. Check your email.',
  'auth.enterEmail': 'Enter your email.',
  'auth.pwShort': 'Password needs at least 8 characters.',
  'auth.enterName': 'Enter your name.',
  'auth.checkWa': 'Check the WhatsApp number: 10 digits, like 98765 43210.',
  'auth.tick': 'Please tick the box to agree, so the coach can see the practice videos.',
  'auth.confirm': 'Check your email to confirm, then sign in.',

  // errors (lib/supa.js, lib/demo.js)
  'err.offline': 'No internet connection. Check your data or Wi-Fi and try again.',
  'err.login': 'Email or password is wrong. Try again.',
  'err.exists': 'This email already has an account. Sign in instead.',
  'err.signInAgain': 'Please sign in again.',
  'err.upload': 'Upload failed ({n})',
  'err.noDemo': 'No demo account with that email. Use the "Try as" buttons.',
  'err.demoExists': 'That email already has an account.',

  // app: coach signed in on the parent app
  'coach.signedIn': 'You are signed in as coach',
  'coach.laptop': 'The coach portal works best on a laptop.',
  'coach.open': 'Open coach portal',
  'coach.asParent': 'Switch to the parent demo',

  // app: tabs
  'tab.today': 'Today',
  'tab.practice': 'Practice',
  'tab.progress': 'Progress',
  'tab.me': 'Me',

  // app: waiting to be added
  'wait.wa': 'Hi Coach, I signed up on the Dawnce app as {who}. Please add my child.',
  'wait.welcome': 'Welcome',
  'wait.welcomeName': 'Welcome, {name}',
  'wait.title': 'Almost there',
  'wait.body': 'Your account is ready. The coach will add your child to a batch, and then this app shows the classes, practice and progress.',
  'wait.message': 'Message the coach on WhatsApp',
  'wait.refresh': 'I have been added: refresh',

  // app: Today
  'greet.morning': 'Good morning',
  'greet.afternoon': 'Good afternoon',
  'greet.evening': 'Good evening',
  'today.noBatch': 'No batch yet. The coach will add {name} to one.',
  'today.homePill': '● Home workout today',
  'today.noLive': 'No live class',
  'today.homeNote': 'Do the routine from the last class at home, then tap the button.',
  'today.didWorkout': "✓ {name} did today's workout",
  'today.weDid': 'We did it',
  'today.classOn': '● Class is on',
  'today.checkedIn': '✓ {name} is checked in',
  'today.imHere': "I'm here",
  'today.join': 'Join the class',
  'today.at': 'At {place}',
  'today.today': 'Today',
  'today.tomorrow': 'Tomorrow',
  'today.attended': '✓ Attended today',
  'today.next': 'Next class',
  'today.noClass': 'No class scheduled',
  'today.startsIn': 'Starts in {time}',
  'today.homeSuffix': ' · home workout',
  'today.opens': 'Check-in opens {n} minutes before class.',
  'stat.streak': 'day streak',
  'stat.classes': 'classes this month',
  'stat.videos': 'practice videos',
  'today.badgeMonth': '{badge} this month',
  'today.noBadge': 'No badge yet this month',
  'today.more1': '{n} more video for {badge}',
  'today.moreN': '{n} more videos for {badge}',
  'today.top': 'Top badge reached. Brilliant!',
  'today.feedback': "Coach's feedback · {date}",
  'today.wellDone': 'Well done!',

  // app: Practice
  'practice.whose': "{name}'s practice",
  'practice.title': 'Practice',
  'practice.intro': "Record today's practice and send it to the coach. Short clips are best: under 1 minute.",
  'practice.record': 'Record now',
  'practice.choose': 'Choose video',
  'practice.sent': 'Sent videos',
  'practice.play': 'Play',
  'practice.waiting': 'Waiting for coach',
  'practice.empty': 'No videos yet. Send the first one today!',
  'stars': '{n} of 3 stars',

  // app: Progress
  'progress.prev': 'Previous month',
  'progress.next': 'Next month',
  'progress.keepGoing': 'Keep going',
  'progress.points': '{n} points',
  'count.video1': '{n} video',
  'count.videoN': '{n} videos',
  'count.class1': '{n} class',
  'count.classN': '{n} classes',
  'progress.of': '{n} of {need} videos for {badge}',
  'progress.topBadge': 'Platinum! The top badge.',
  'progress.attendance': 'Attendance',
  'cal.attended': 'Attended',
  'cal.missed': 'Missed',
  'cal.coming': 'Coming up',
  'progress.topDancers': 'Top dancers in {batch}',
  'progress.theBatch': 'the batch',
  'progress.rule': 'Points: {a} per class, {v} per video, {s} per star from the coach.',
  'lb.noBatch': 'No batch yet.',
  'lb.pts': 'pts',
  'lb.none': 'No points yet this month.',
  'lb.fail': 'Could not load: {err}',

  // app: Me
  'me.waHi': 'Hi Coach, ',
  'me.account': 'My account',
  'me.children': 'Children',
  'me.age': '{n} yrs',
  'me.noBatch': 'No batch yet',
  'fee.paid': 'Paid',
  'fee.dueAmount': 'Fee due {amount}',
  'fee.due': 'Due',
  'me.fees': 'Fees',
  'me.noFees': 'No fees recorded yet.',
  'me.privacy': 'Privacy',
  'me.agreed': "You agreed on {date} that the coach sees your child's practice videos and attendance, only to teach.",
  'me.privacyInfo': 'The coach sees the practice videos you send and the attendance, only to teach and give feedback.',
  'me.mediaOk': "Locker Tamizh may share my child's clips in its posts.",
  'me.reminders': 'Reminders',
  'me.remind': 'Remind me on this phone when check-in opens ({n} minutes before class).',
  'me.inviteText': 'My child dances every morning with {program} by {brand}. Book a trial class here: {url}',
  'me.invite': 'Invite a friend',
  'me.message': 'Message the coach',
  'me.by': '{program} by {brand}',
  'me.demo': ' · demo',

  // app: actions, toasts, celebrations
  'net.offline': 'No internet connection. Check your data or Wi-Fi.',
  'toast.remindOn': 'Reminders on',
  'toast.remindOff': 'Reminders off',
  'toast.mediaOn': 'Thank you. Noted.',
  'toast.mediaOff': 'Noted: clips stay private.',
  'toast.saveFail': 'Could not save: {err}',
  'cel.in': "You're in!",
  'cel.row': '{name} · {n} classes in a row',
  'cel.great': 'Have a great class, {name}',
  'toast.already': 'Already checked in today.',
  'toast.checkFail': 'Could not check in: {err}',
  'toast.pickVideo': 'Please pick a video.',
  'toast.tooLong': 'That video is {n} minutes long. Please send a clip under 3 minutes.',
  'toast.tooBig': 'That video is {n} MB, too big to send. Tap "Record now": videos recorded in the app are small.',
  'send.title': 'Send to coach',
  'send.what': 'What did {name} practise? (optional)',
  'send.placeholder': 'Wrist rolls, points, full routine…',
  'send.preparing': 'Preparing…',
  'send.preparingPct': 'Preparing {n}%',
  'send.tooBig': 'the video is {n} MB. Use "Record now" in the app: its videos are small',
  'send.sending': 'Sending {mb} MB…',
  'send.sendingPct': 'Sending {mb} MB · {n}%',
  'send.saving': 'Saving…',
  'cel.badge': '{badge}!',
  'cel.unlocked': '{name} unlocked the {badge} badge this month',
  'cel.sent': 'Sent!',
  'cel.soon': 'The coach will watch it soon',
  'toast.sendFail': 'Could not send: {err}',
  'play.sample': 'Sample clip · demo',
  'play.cleared': "This video was cleared from storage after it was reviewed. The coach's stars and words are kept.",
  'play.coach': 'Coach',

  // recorder (lib/video.js)
  'rec.dark': 'Too dark to see you. Turn on a light, or check the camera is not covered.',
  'rec.start': 'Start recording',
  'rec.stop': 'Stop recording',
  'rec.flip': 'Switch camera',
  'rec.blocked': 'Camera is blocked. Allow camera and microphone for Dawnce in the phone settings, then try again.',
  'rec.fail': 'Could not open the camera: {err}',
  'rec.shrinkFail': 'Could not make the video smaller. Keep the screen on while it prepares.',

  // phone reminders (lib/remind.js)
  'rem.homeTitle': '{program}: home workout today',
  'rem.title': '{program} starts at {time}',
  'rem.homeBody': 'Do the routine at home, then tap "We did it".',
  'rem.body': 'Tap to check in for {batch}.',

  // trial form (enroll/index.html)
  'enroll.pageTitle': 'Join Dawnce · Locker Tamizh',
  'enroll.h1': 'Start your mornings dancing',
  'enroll.lead': 'Dawnce is a live online dance class at sunrise. Leave your details and the coach will call you to set up a trial class.',
  'enroll.child': 'Who will dance? (name)',
  'enroll.age': 'Age group',
  'enroll.choose': 'Choose',
  'enroll.age1': '5 to 8',
  'enroll.age2': '9 to 12',
  'enroll.age3': '13 to 17',
  'enroll.age4': 'Adult (18+)',
  'enroll.batch': 'Preferred batch',
  'enroll.loadingBatches': 'Loading batches…',
  'enroll.more': 'More (optional)',
  'enroll.msg': 'Anything we should know?',
  'enroll.submit': 'Book a trial class',
  'enroll.notLoaded': 'This form did not load properly. Please refresh the page.',
  'enroll.notSure': 'Not sure yet',
  'enroll.anyBatch': 'Any batch',
  'enroll.errName': 'Please enter your name.',
  'enroll.errPhone': 'Please check the WhatsApp number: 10 digits, like 98765 43210.',
  'enroll.wa': 'Hi Coach, I just booked a {program} trial class for {child}. - {name}',
  'enroll.waNoChild': 'Hi Coach, I just booked a {program} trial class for my child. - {name}',
  'enroll.thanks': 'Thank you, {name}!',
  'enroll.requestFor': "We have your request for {child}'s trial class. Here is what happens next:",
  'enroll.requestA': 'We have your request for a trial class. Here is what happens next:',
  'enroll.step1': 'The coach calls you on {phone} to pick a day.',
  'enroll.step2': 'The coach sends you the class link.',
  'enroll.step3': 'Your child dances at sunrise. Camera on, comfortable clothes.',
  'enroll.sayHi': 'Say hi on WhatsApp',
  'enroll.sendFail': 'Could not send. Please try again. ({err})',
};

export const ta = {
  // shared
  'loading': 'லோட் ஆகுது…',
  'signOut': 'லாக் அவுட்',
  'cancel': 'வேண்டாம்',
  'send': 'அனுப்பு',
  'close': 'மூடு',
  'email': 'ஈமெயில்',
  'parentName': 'பெற்றோர் பெயர்',
  'waNumber': 'WhatsApp நம்பர்',
  'minutes': '{n} நிமிஷம்',
  'hoursMinutes': '{h} மணி {m} நிமிஷம்',
  'mode.online': 'ஆன்லைன்',
  'mode.studio': 'ஸ்டூடியோவில்',
  'badge.silver': 'சில்வர்',
  'badge.gold': 'கோல்ட்',
  'badge.platinum': 'பிளாட்டினம்',
  'days.every': 'தினமும்',
  'day.0': 'ஞாயிறு', 'day.1': 'திங்கள்', 'day.2': 'செவ்வாய்', 'day.3': 'புதன்', 'day.4': 'வியாழன்', 'day.5': 'வெள்ளி', 'day.6': 'சனி',
  'dayInitial.0': 'ஞா', 'dayInitial.1': 'தி', 'dayInitial.2': 'செ', 'dayInitial.3': 'பு', 'dayInitial.4': 'வி', 'dayInitial.5': 'வெ', 'dayInitial.6': 'ச',

  // demo bar and sign-in
  'demo.bar': 'டெமோ · மாதிரி டேட்டா',
  'demo.reset': 'ரீசெட்',
  'demo.exit': 'வெளியேறு',
  'auth.tagCoach': 'Coach portal',
  'auth.tag': 'தினமும் காலையில டான்ஸ்',
  'auth.consent': 'நான் குழந்தையோட அம்மா / அப்பா / பாதுகாவலர். என் குழந்தையோட பிராக்டிஸ் video-க்களையும் class attendance-ஐயும் coach பார்க்கலாம், சொல்லிக்கொடுக்கவும் feedback தரவும் மட்டும்.',
  'auth.mediaOpt': 'விருப்பம் இருந்தா: என் குழந்தையோட clips-ஐ Locker Tamizh அவங்க posts-ல போடலாம்.',
  'auth.password': 'பாஸ்வேர்ட்',
  'auth.create': 'அக்கவுண்ட் உருவாக்கு',
  'auth.signIn': 'லாகின்',
  'auth.have': 'ஏற்கனவே அக்கவுண்ட் இருக்கா?',
  'auth.new': 'Dawnce-க்கு புதுசா?',
  'auth.createLink': 'அக்கவுண்ட் உருவாக்குங்க',
  'auth.forgot': 'பாஸ்வேர்ட் மறந்துட்டீங்களா?',
  'auth.tryNoPw': 'பாஸ்வேர்ட் இல்லாம டெமோ பாருங்க',
  'auth.tryCoach': 'Coach-ஆ பாருங்க',
  'auth.tryParent': 'பெற்றோரா பாருங்க',
  'auth.seeDemo': 'மாதிரி டேட்டாவோட டெமோ பாருங்க',
  'auth.typeEmail': 'முதல்ல உங்க ஈமெயில் போடுங்க, அப்புறம் "பாஸ்வேர்ட் மறந்துட்டீங்களா?" தட்டுங்க.',
  'auth.resetSent': 'ரீசெட் லிங்க் அனுப்பியாச்சு. ஈமெயில் பாருங்க.',
  'auth.enterEmail': 'உங்க ஈமெயில் போடுங்க.',
  'auth.pwShort': 'பாஸ்வேர்ட்ல குறைஞ்சது 8 எழுத்து வேணும்.',
  'auth.enterName': 'உங்க பெயர் போடுங்க.',
  'auth.checkWa': 'WhatsApp நம்பரை சரிபாருங்க: 10 இலக்கம், உதாரணம் 98765 43210.',
  'auth.tick': 'சம்மதம்னு பெட்டியில டிக் பண்ணுங்க, அப்போ தான் coach பிராக்டிஸ் video-க்களை பார்க்க முடியும்.',
  'auth.confirm': 'ஈமெயில்ல confirm பண்ணிட்டு, அப்புறம் லாகின் பண்ணுங்க.',

  // errors
  'err.offline': 'இன்டர்நெட் இல்ல. மொபைல் டேட்டா அல்லது Wi-Fi பாருங்க, மறுபடி முயற்சி பண்ணுங்க.',
  'err.login': 'ஈமெயில் அல்லது பாஸ்வேர்ட் தப்பு. மறுபடி முயற்சி பண்ணுங்க.',
  'err.exists': 'இந்த ஈமெயிலுக்கு ஏற்கனவே அக்கவுண்ட் இருக்கு. லாகின் பண்ணுங்க.',
  'err.signInAgain': 'மறுபடி லாகின் பண்ணுங்க.',
  'err.upload': 'அப்லோட் ஆகல ({n})',
  'err.noDemo': 'இந்த ஈமெயில்ல டெமோ அக்கவுண்ட் இல்ல. மேல இருக்கற "பாருங்க" பட்டன்களை தட்டுங்க.',
  'err.demoExists': 'இந்த ஈமெயிலுக்கு ஏற்கனவே அக்கவுண்ட் இருக்கு.',

  // coach on the parent app
  'coach.signedIn': 'நீங்க coach-ஆ லாகின் பண்ணியிருக்கீங்க',
  'coach.laptop': 'Coach portal லேப்டாப்ல தான் நல்லா வேலை செய்யும்.',
  'coach.open': 'Coach portal திற',
  'coach.asParent': 'பெற்றோர் டெமோவுக்கு மாறு',

  // tabs
  'tab.today': 'இன்னைக்கு',
  'tab.practice': 'பிராக்டிஸ்',
  'tab.progress': 'முன்னேற்றம்',
  'tab.me': 'நான்',

  // waiting
  'wait.wa': 'வணக்கம் Coach, நான் Dawnce app-ல {who}-ஆ சைன் அப் பண்ணியிருக்கேன். என் குழந்தையை சேர்த்துடுங்க.',
  'wait.welcome': 'வணக்கம்',
  'wait.welcomeName': 'வணக்கம், {name}',
  'wait.title': 'கிட்டத்தட்ட ரெடி',
  'wait.body': 'உங்க அக்கவுண்ட் ரெடி. Coach உங்க குழந்தையை ஒரு batch-ல சேர்ப்பாங்க. அப்புறம் இந்த app-ல class, பிராக்டிஸ், முன்னேற்றம் எல்லாம் தெரியும்.',
  'wait.message': 'Coach-க்கு WhatsApp பண்ணுங்க',
  'wait.refresh': 'சேர்த்தாச்சு: ரெஃப்ரெஷ்',

  // Today
  'greet.morning': 'காலை வணக்கம்',
  'greet.afternoon': 'மதிய வணக்கம்',
  'greet.evening': 'மாலை வணக்கம்',
  'today.noBatch': 'இன்னும் batch இல்ல. Coach {name}-ஐ ஒரு batch-ல சேர்ப்பாங்க.',
  'today.homePill': '● இன்னைக்கு வீட்டுல workout',
  'today.noLive': 'Live class இல்ல',
  'today.homeNote': 'போன class-ல பண்ண routine-ஐ வீட்டுல பண்ணுங்க, அப்புறம் பட்டனை தட்டுங்க.',
  'today.didWorkout': '✓ {name} இன்னைக்கு workout பண்ணியாச்சு',
  'today.weDid': 'பண்ணிட்டோம்',
  'today.classOn': '● Class நடக்குது',
  'today.checkedIn': '✓ {name} check-in ஆயாச்சு',
  'today.imHere': 'வந்துட்டேன்',
  'today.join': 'Class-ல சேருங்க',
  'today.at': 'இடம்: {place}',
  'today.today': 'இன்னைக்கு',
  'today.tomorrow': 'நாளைக்கு',
  'today.attended': '✓ இன்னைக்கு வந்தாச்சு',
  'today.next': 'அடுத்த class',
  'today.noClass': 'Class எதுவும் இல்ல',
  'today.startsIn': 'இன்னும் {time}-ல ஆரம்பம்',
  'today.homeSuffix': ' · வீட்டுல workout',
  'today.opens': 'Class-க்கு {n} நிமிஷம் முன்னாடி check-in திறக்கும்.',
  'stat.streak': 'நாள் தொடர்ச்சி',
  'stat.classes': 'இந்த மாசம் class',
  'stat.videos': 'பிராக்டிஸ் video',
  'today.badgeMonth': 'இந்த மாசம் {badge}',
  'today.noBadge': 'இந்த மாசம் இன்னும் badge இல்ல',
  'today.more1': '{badge}-க்கு இன்னும் {n} video',
  'today.moreN': '{badge}-க்கு இன்னும் {n} video',
  'today.top': 'டாப் badge கிடைச்சாச்சு. சூப்பர்!',
  'today.feedback': 'Coach சொன்னது · {date}',
  'today.wellDone': 'சூப்பரா பண்ணியிருக்கீங்க!',

  // Practice
  'practice.whose': '{name}-ஓட பிராக்டிஸ்',
  'practice.title': 'பிராக்டிஸ்',
  'practice.intro': 'இன்னைக்கு பிராக்டிஸை record பண்ணி coach-க்கு அனுப்புங்க. சின்ன clip தான் பெஸ்ட்: 1 நிமிஷத்துக்குள்ள.',
  'practice.record': 'இப்போ record',
  'practice.choose': 'Video தேர்வு',
  'practice.sent': 'அனுப்பின video',
  'practice.play': 'ப்ளே',
  'practice.waiting': 'Coach பார்க்கணும்',
  'practice.empty': 'இன்னும் video இல்ல. இன்னைக்கே முதல் video அனுப்புங்க!',
  'stars': '3-ல {n} ஸ்டார்',

  // Progress
  'progress.prev': 'போன மாசம்',
  'progress.next': 'அடுத்த மாசம்',
  'progress.keepGoing': 'தொடர்ந்து பண்ணுங்க',
  'progress.points': '{n} points',
  'count.video1': '{n} video',
  'count.videoN': '{n} video',
  'count.class1': '{n} class',
  'count.classN': '{n} class',
  'progress.of': '{badge}-க்கு {need}-ல {n} video',
  'progress.topBadge': 'பிளாட்டினம்! டாப் badge.',
  'progress.attendance': 'வருகை',
  'cal.attended': 'வந்தது',
  'cal.missed': 'வரல',
  'cal.coming': 'வரப்போவது',
  'progress.topDancers': '{batch}-ல டாப் டான்சர்ஸ்',
  'progress.theBatch': 'batch',
  'progress.rule': 'Points: ஒரு class-க்கு {a}, ஒரு video-க்கு {v}, coach தர்ற ஒரு ஸ்டாருக்கு {s}.',
  'lb.noBatch': 'இன்னும் batch இல்ல.',
  'lb.pts': 'points',
  'lb.none': 'இந்த மாசம் இன்னும் points இல்ல.',
  'lb.fail': 'லோட் ஆகல: {err}',

  // Me
  'me.waHi': 'வணக்கம் Coach, ',
  'me.account': 'என் அக்கவுண்ட்',
  'me.children': 'குழந்தைகள்',
  'me.age': '{n} வயசு',
  'me.noBatch': 'இன்னும் batch இல்ல',
  'fee.paid': 'கட்டியாச்சு',
  'fee.dueAmount': 'ஃபீஸ் பாக்கி {amount}',
  'fee.due': 'பாக்கி',
  'me.fees': 'ஃபீஸ்',
  'me.noFees': 'இன்னும் ஃபீஸ் எதுவும் பதிவாகல.',
  'me.privacy': 'பிரைவசி',
  'me.agreed': '{date} அன்னைக்கு நீங்க சம்மதிச்சீங்க: உங்க குழந்தையோட பிராக்டிஸ் video-க்களையும் attendance-ஐயும் coach பார்ப்பாங்க, சொல்லிக்கொடுக்க மட்டும்.',
  'me.privacyInfo': 'நீங்க அனுப்பற பிராக்டிஸ் video-க்களையும் attendance-ஐயும் coach பார்ப்பாங்க, சொல்லிக்கொடுக்கவும் feedback தரவும் மட்டும்.',
  'me.mediaOk': 'என் குழந்தையோட clips-ஐ Locker Tamizh அவங்க posts-ல போடலாம்.',
  'me.reminders': 'ரிமைண்டர்',
  'me.remind': 'Check-in திறக்கும்போது இந்த போன்ல ஞாபகப்படுத்து (class-க்கு {n} நிமிஷம் முன்னாடி).',
  'me.inviteText': 'என் குழந்தை தினமும் காலையில {brand}-ஓட {program}-ல டான்ஸ் ஆடுது. Trial class-க்கு இங்க புக் பண்ணுங்க: {url}',
  'me.invite': 'நண்பரை கூப்பிடுங்க',
  'me.message': 'Coach-க்கு மெசேஜ்',
  'me.by': '{brand}-ஓட {program}',
  'me.demo': ' · டெமோ',

  // actions, toasts, celebrations
  'net.offline': 'இன்டர்நெட் இல்ல. மொபைல் டேட்டா அல்லது Wi-Fi பாருங்க.',
  'toast.remindOn': 'ரிமைண்டர் ஆன்',
  'toast.remindOff': 'ரிமைண்டர் ஆஃப்',
  'toast.mediaOn': 'நன்றி. குறிச்சுக்கிட்டோம்.',
  'toast.mediaOff': 'குறிச்சுக்கிட்டோம்: clips பிரைவேட்டா இருக்கும்.',
  'toast.saveFail': 'சேவ் ஆகல: {err}',
  'cel.in': 'வந்தாச்சு!',
  'cel.row': '{name} · தொடர்ந்து {n} class',
  'cel.great': 'நல்லா ஆடுங்க, {name}',
  'toast.already': 'இன்னைக்கு ஏற்கனவே check-in ஆயாச்சு.',
  'toast.checkFail': 'Check-in ஆகல: {err}',
  'toast.pickVideo': 'ஒரு video-வை தேர்ந்தெடுங்க.',
  'toast.tooLong': 'இந்த video {n} நிமிஷம் நீளம். 3 நிமிஷத்துக்குள்ள ஒரு clip அனுப்புங்க.',
  'toast.tooBig': 'இந்த video {n} MB, அனுப்ப ரொம்ப பெருசு. "இப்போ record" தட்டுங்க: app-ல record பண்ற video சின்னதா இருக்கும்.',
  'send.title': 'Coach-க்கு அனுப்பு',
  'send.what': '{name} என்ன பிராக்டிஸ் பண்ணாங்க? (விருப்பம் இருந்தா)',
  'send.placeholder': 'Wrist rolls, points, முழு routine…',
  'send.preparing': 'ரெடி பண்றோம்…',
  'send.preparingPct': 'ரெடி பண்றோம் {n}%',
  'send.tooBig': 'video {n} MB இருக்கு. App-ல "இப்போ record" பயன்படுத்துங்க: அதோட video சின்னதா இருக்கும்',
  'send.sending': '{mb} MB அனுப்பறோம்…',
  'send.sendingPct': '{mb} MB அனுப்பறோம் · {n}%',
  'send.saving': 'சேவ் பண்றோம்…',
  'cel.badge': '{badge}!',
  'cel.unlocked': 'இந்த மாசம் {name}-க்கு {badge} badge கிடைச்சிருக்கு',
  'cel.sent': 'அனுப்பியாச்சு!',
  'cel.soon': 'Coach சீக்கிரம் பார்ப்பாங்க',
  'toast.sendFail': 'அனுப்ப முடியல: {err}',
  'play.sample': 'மாதிரி clip · டெமோ',
  'play.cleared': 'Coach பார்த்த பிறகு இந்த video நீக்கப்பட்டது. Coach தந்த ஸ்டார்களும் வார்த்தைகளும் அப்படியே இருக்கு.',
  'play.coach': 'Coach',

  // recorder
  'rec.dark': 'ரொம்ப இருட்டா இருக்கு. லைட் போடுங்க, இல்லன்னா camera மூடியிருக்கான்னு பாருங்க.',
  'rec.start': 'Record ஆரம்பி',
  'rec.stop': 'Record நிறுத்து',
  'rec.flip': 'Camera மாத்து',
  'rec.blocked': 'Camera-க்கு அனுமதி இல்ல. போன் settings-ல Dawnce-க்கு camera, மைக் அனுமதி கொடுத்துட்டு மறுபடி முயற்சி பண்ணுங்க.',
  'rec.fail': 'Camera திறக்க முடியல: {err}',
  'rec.shrinkFail': 'Video-வை சின்னதாக்க முடியல. ரெடி ஆகற வரைக்கும் ஸ்கிரீனை ஆன்லயே வெச்சிருங்க.',

  // phone reminders
  'rem.homeTitle': '{program}: இன்னைக்கு வீட்டுல workout',
  'rem.title': '{program} {time}-க்கு ஆரம்பம்',
  'rem.homeBody': 'Routine-ஐ வீட்டுல பண்ணுங்க, அப்புறம் "பண்ணிட்டோம்" தட்டுங்க.',
  'rem.body': '{batch}-க்கு check-in பண்ண தட்டுங்க.',

  // trial form
  'enroll.pageTitle': 'Dawnce-ல சேருங்க · Locker Tamizh',
  'enroll.h1': 'காலையை டான்ஸோட ஆரம்பிங்க',
  'enroll.lead': 'Dawnce, சூரியன் உதிக்கும்போது நடக்கற live ஆன்லைன் டான்ஸ் class. உங்க விவரங்களை கொடுங்க, trial class ஏற்பாடு பண்ண coach உங்களை கூப்பிடுவாங்க.',
  'enroll.child': 'யார் ஆடப்போறாங்க? (பெயர்)',
  'enroll.age': 'வயசு',
  'enroll.choose': 'தேர்வு',
  'enroll.age1': '5 முதல் 8',
  'enroll.age2': '9 முதல் 12',
  'enroll.age3': '13 முதல் 17',
  'enroll.age4': 'பெரியவங்க (18+)',
  'enroll.batch': 'விருப்பமான batch',
  'enroll.loadingBatches': 'Batch-கள் லோட் ஆகுது…',
  'enroll.more': 'இன்னும் (விருப்பம் இருந்தா)',
  'enroll.msg': 'நாங்க தெரிஞ்சுக்க வேண்டியது ஏதாவது?',
  'enroll.submit': 'Trial class புக் பண்ணுங்க',
  'enroll.notLoaded': 'இந்த form சரியா லோட் ஆகல. பேஜை ரெஃப்ரெஷ் பண்ணுங்க.',
  'enroll.notSure': 'இன்னும் தெரியல',
  'enroll.anyBatch': 'எந்த batch-னாலும் சரி',
  'enroll.errName': 'உங்க பெயர் போடுங்க.',
  'enroll.errPhone': 'WhatsApp நம்பரை சரிபாருங்க: 10 இலக்கம், உதாரணம் 98765 43210.',
  'enroll.wa': 'வணக்கம் Coach, {child}-க்கு {program} trial class இப்போ தான் புக் பண்ணேன். - {name}',
  'enroll.waNoChild': 'வணக்கம் Coach, என் குழந்தைக்கு {program} trial class இப்போ தான் புக் பண்ணேன். - {name}',
  'enroll.thanks': 'நன்றி, {name}!',
  'enroll.requestFor': '{child}-ஓட trial class request கிடைச்சுது. அடுத்து என்ன நடக்கும்:',
  'enroll.requestA': 'உங்க trial class request கிடைச்சுது. அடுத்து என்ன நடக்கும்:',
  'enroll.step1': 'ஒரு நாள் முடிவு பண்ண coach உங்களை {phone}-ல கூப்பிடுவாங்க.',
  'enroll.step2': 'Coach உங்களுக்கு class லிங்க் அனுப்புவாங்க.',
  'enroll.step3': 'உங்க குழந்தை சூரியன் உதிக்கும்போது ஆடும். Camera ஆன், வசதியான டிரெஸ்.',
  'enroll.sayHi': 'WhatsApp-ல ஹாய் சொல்லுங்க',
  'enroll.sendFail': 'அனுப்ப முடியல. மறுபடி முயற்சி பண்ணுங்க. ({err})',
};
