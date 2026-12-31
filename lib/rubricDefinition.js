/**
 * Official Ministry of Education Rubric Definition — Smartphones Alternative
 * "תכנון ותכנות מערכות" — 5 Units, תשפ"ז (smartphonesProject-5.pdf)
 */

export const RUBRIC_META = {
  year: 'תשפ"ז',
  subject: 'תכנון ותכנות מערכות — חלופה טלפונים חכמים (5 יח"ל)',
  projectBookWeight: 20,
  liveExamWeight: 80,
  maxBonusPoints: 10,
  maxTotalScore: 100,
};

export const MANDATORY_ITEMS = [
  {
    id: 1,
    title: 'אפליקציית אנדרואיד עובדת ללא קריסות',
    description:
      'האפליקציה מהווה אפליקציה לטלפונים חכמים בסביבת אנדרואיד ועובדת בזמן הבחינה ללא קריסות (הרצה מלאה נבדקת בפועל באמולטור או בטלפון).',
  },
  {
    id: 2,
    title: 'לוגיקה מורכבת',
    description:
      'האפליקציה חייבת לכלול לוגיקה עסקית/אלגוריתמית מורכבת; עמידה בדרישות המינימום אינה תנאי מספק לקבלת ציון גבוה.',
  },
  {
    id: 3,
    title: 'ממשק גרפי אינטראקטיבי ומספר מסכים',
    description:
      'שימוש במספר מסכים (Activities / Fragments / Screens) בהתאם לצורך, תוך הקפדה על הנדסת אנוש, אסתטיקה, נוחות שימוש וממשק ברור.',
  },
  {
    id: 4,
    title: 'אירועים, מאזינים והרשאות זמן-ריצה',
    description:
      'שימוש באירועים: פקדים, מאזינים, מקשים ואירועי מערכת (כגון שיחה נכנסת או ניתוק תקשורת) והרשאות זמן-ריצה בהתאם לאופי הפרויקט.',
  },
];

export const SECTION_5_AI_TRACKS = [
  {
    track: 1,
    name: 'אינטגרציית מודל שפה (LLM API) עם פלט מובנה',
    requirement:
      'הגדרת Structured Output / JSON Schema מול המודל ופיענוח (Parsing) לנתונים המשולבים בלוגיקת האפליקציה (לא הצגת טקסט חופשי בלבד).',
  },
  {
    track: 2,
    name: 'מודלים מוכנים מראש (Pre-Trained Models)',
    requirement:
      'ML Kit, MediaPipe, OpenCV או TensorFlow Lite לזיהוי/ניתוח/OCR/קול/סיווג ושילוב תוצאות הניתוח המבניות בלוגיקת האפליקציה.',
  },
  {
    track: 3,
    name: 'סוכן בינה מלאכותית (AI Agent)',
    requirement:
      'סוכן חכם בזמן ריצה המבוסס LLM המקבל קלט בשפה טבעית ומזמן פונקציות או לוגיקה פנימית במערכת.',
  },
  {
    track: 4,
    name: 'אימון מודל מותאם אישית (ML Pipeline)',
    requirement:
      'Dataset, כתיבת קוד עיבוד נתונים ואימון בסביבה חיצונית, ייצוא המודל והטמעתו לחיזוי. Teachable Machine ללא קוד אלגוריתמי אינו קביל.',
  },
];

export const SECTION_6_TOPICS = [
  { number: 1, name: 'JobScheduler / WorkManager' },
  { number: 2, name: 'RecyclerView' },
  {
    number: 3,
    name: 'הורדת נתוני מידע (לא תמונות/מוזיקה) ושימוש בהם',
    note2028: 'בתשפ"ח יועבר לסעיף 10',
  },
  {
    number: 4,
    name: 'מחלקת Service משמעותית בהקשר לאפליקציה',
    warning: 'שימוש ב-MediaPlayer בלבד אינו עונה על הדרישה',
  },
  {
    number: 5,
    name: 'מסד נתונים עם יחסים מורכבים ו-DAO מתקדם',
    detail: '@Embedded, @Relation, JOIN, GROUP BY, many-to-many',
  },
  {
    number: 6,
    name: 'כתיבת ContentProvider המוגדר ב-Manifest כ-<provider>',
  },
  {
    number: 7,
    name: 'ViewPager בשילוב Fragment / ContentView',
    note2028: 'בתשפ"ח יבוטל',
  },
  { number: 8, name: 'Thread / Handler (או Task בסביבת MAUI)' },
  { number: 9, name: 'MAUI: הקפצת והאזנה לאירועים מאובייקט (Invoke)' },
  { number: 10, name: 'MAUI: DataBinding, Converter, ViewBinding' },
  { number: 11, name: 'MAUI: ObservableCollection + CollectionView' },
  { number: 12, name: 'שימוש מקיף ב-MVVM (או MVC) בכל הפרויקט' },
];

export const SECTION_9_TOPICS = [
  { number: 1, name: 'SurfaceView לצורך מימוש גרפי' },
  { number: 2, name: 'AlarmManager + Notification' },
  { number: 3, name: 'ירושה ממחלקת View / Drawable (IDrawable)' },
  { number: 4, name: 'GoogleMaps (או שירות מפות דומה) ונתוני מיקום' },
  { number: 5, name: 'מאזיני מיקום / תנועה' },
  { number: 6, name: 'Bluetooth' },
  { number: 7, name: 'NFC' },
  { number: 8, name: 'תקשורת בין מחשבים (Sockets / WebSockets / P2P)' },
  { number: 9, name: 'פיתוח API בצד שרת' },
  { number: 10, name: 'כתיבת מנוע מח / מודל אלגוריתמי מורכב' },
  { number: 11, name: 'טכנולוגיה חדשה (עיבוד תמונה, זיהוי קול וכו׳)' },
  { number: 12, name: 'אפליקציית רב-משתתפים סימולטנית בזמן אמת' },
];

export const SECTION_10_TOPICS = [
  { number: 1, name: 'BroadcastReceiver / Messaging' },
  { number: 2, name: 'SharedPreferences' },
  { number: 3, name: 'Camera & Gallery' },
  { number: 4, name: 'ירושה ממחלקת AsyncTask' },
  { number: 5, name: 'Microphone' },
  { number: 6, name: 'GPS' },
  { number: 7, name: 'ActivityResultContract' },
  { number: 8, name: 'CountDownTimer' },
  { number: 9, name: 'TextToSpeech' },
  { number: 10, name: 'SpeechToText' },
  { number: 11, name: 'חיישנים (Sensors)' },
  { number: 12, name: 'Calendar עם לוגיקת סינון' },
  { number: 13, name: 'שימוש ב-ContentProvider' },
];

export const QUALITY_METRICS = [
  { id: 11, title: 'רמת קושי, מקוריות ומורכבות הקוד' },
  { id: 12, title: 'תכנות מונחה עצמים (OOP) והפרדת לוגיקה ותצוגה (MVC/MVVM)' },
  { id: 13, title: 'שימוש בתפריטים ו/או תיבות דו-שיח' },
  { id: 14, title: 'מוסכמות, סגנון תכנות ותיעוד (כולל ציון קוד חיצוני/AI)' },
  { id: 15, title: 'מבני נתונים מתאימים לפרויקט' },
  { id: 16, title: 'שימוש רלוונטי ומותאם בתכני החובה' },
];

export const QUIZ_LEVELS = [
  {
    level: 1,
    key: 'level1',
    shortLabel: 'רמה 1 · מבנה וניווט',
    title: 'רמה 1 — היכרות, מבנה וניווט בפרויקט',
    description: 'מסכים, הגדרות ב-AndroidManifest.xml, הרשאות, תפקידי מחלקות ופריסות XML.',
  },
  {
    level: 2,
    key: 'level2',
    shortLabel: 'רמה 2 · אירועים וזרימה',
    title: 'רמה 2 — אירועים, ממשק וזרימת נתונים',
    description: 'מאזינים, מחזור חיים, מעבר בין מסכים (Intent/Bundle), תפריטים ותיבות דו-שיח.',
  },
  {
    level: 3,
    key: 'level3',
    shortLabel: 'רמה 3 · DB, OOP וסעיף 6',
    title: 'רמה 3 — בסיס נתונים, OOP ונושאי סעיף 6',
    description: 'שמירה ושליפה מבסיס הנתונים, מבני נתונים, הורשה/הכלה ומימוש נושאי הליבה.',
  },
  {
    level: 4,
    key: 'level4',
    shortLabel: 'רמה 4 · תיאוריה והרחבות',
    title: 'רמה 4 — ארכיטקטורה, הרחבות ותיאוריה',
    description: 'נימוק בחירות הנדסיות, אסינכרוניות, מצבי קצה והתיאוריה מאחורי ההרחבות.',
  },
  {
    level: 5,
    key: 'level5',
    shortLabel: 'רמה 5 · אתגר בוחן בגרות',
    title: 'רמה 5 — אתגר בוחן בגרות, דיבוג ושינוי חי',
    description: '״מה יקרה אם נמחק/נשנה שורה X?״, איתור באגים ותכנון תוספות בזמן הבחינה.',
  },
];

export const EXAM_DAY_CHECKLIST = [
  {
    id: 'run_live',
    category: 'חלק ב׳ — הרצה חיה',
    title: 'האפליקציה רצה חי ללא קריסות (אמולטור / טלפון חכם)',
    detail: 'לא ניתן להציג סרטון או מצגת במקום הרצה. מומלץ לשמור קובץ APK מוכן לגיבוי.',
  },
  {
    id: 'end_to_end',
    category: 'חלק ב׳ — תהליך שלם (10%)',
    title: 'הדגמת תהליך שלם מקצה לקצה כולל שמירה וטעינת נתונים',
    detail: 'הבוחן מצפה להוכחת יכולת עובדת (כולל Persist אמיתי ב-DB והעלאה מחדש).',
  },
  {
    id: 'book_appearance',
    category: 'חלק א׳ — מראה התיק (15% מתוך 20%)',
    title: 'ספר פרויקט מעומד לפי התבנית',
    detail: 'שער פתיחה, תוכן עניינים מקושר, גופן אחיד, כותרות, מספרי עמודים ושוליים אחידים.',
  },
  {
    id: 'book_content',
    category: 'חלק א׳ — תוכן התיק (85% מתוך 20%)',
    title: 'כל פרקי החובה בתיק הפרויקט (ארכיטקטורה, מימוש, DB, מדריך למשתמש ורפלקציה)',
    detail: 'דיאגרמת מסכים וצילומי מסך, תרשימי מחלקות וזרימה, תיאור טבלאות/אוספים וסיכום אישי מעמיק.',
  },
  {
    id: 'code_appendix',
    category: 'חלק א׳ — נספח קוד (10% מהתיק)',
    title: 'תדפיס קוד מלא ומתועד כטקסט (לא כתמונה!)',
    detail: 'כולל סימון ברור ומודגש של כל קטע קוד שנלקח מהאינטרנט או נוצר בעזרת כלי AI.',
  },
  {
    id: 'originality',
    category: 'סעיף 17 — מקוריות בכיתה',
    title: 'וידוא שהפרויקט שונה מהותית מפרויקטים אחרים בכיתה',
    detail: 'דמיון בקוד, במחלקות או בנושא בין תלמידים מוריד בהכרח מרמת הפרויקט ומהציון.',
  },
];

export const PART_B_WEIGHTS = [
  { label: 'הצגה ושליטה בפרויקט', weight: '10%' },
  { label: 'פרויקט עובד מקצה לקצה', weight: '10%' },
  { label: 'אחסון וטיפול בבסיס נתונים', weight: '10%' },
  { label: 'שימוש בנושאי סעיף 6', weight: '10%' },
  { label: 'שליטה בקוד וניווט בו', weight: '25%' },
  { label: 'שליטה בחומר התיאורטי', weight: '15%' },
  { label: 'הרחבה ראשונה (סעיפים 9/10)', weight: '10%' },
  { label: 'הרחבה שנייה (סעיפים 9/10)', weight: '10%' },
  { label: 'הרחבות נוספות / בונוס (עד תקרה של 100)', weight: '+10%' },
];
