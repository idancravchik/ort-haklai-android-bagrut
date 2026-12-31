import {
  MANDATORY_ITEMS,
  QUALITY_METRICS,
  QUIZ_LEVELS,
  SECTION_6_TOPICS,
  SECTION_9_TOPICS,
  SECTION_10_TOPICS,
} from './rubricDefinition.js';

function findMatches(files, regex, maxHits = 6) {
  const hits = [];
  for (const file of files) {
    if (!file || typeof file.content !== 'string') continue;
    const lines = file.content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      if (regex.test(lines[i])) {
        hits.push({
          file: file.path,
          line: i + 1,
          snippet: lines[i].trim().slice(0, 140),
        });
        if (hits.length >= maxHits) return hits;
      }
      regex.lastIndex = 0;
    }
  }
  return hits;
}

function uniqueFiles(hits) {
  return [...new Set(hits.map((h) => h.file))];
}

function hasAny(files, regex) {
  return findMatches(files, regex, 1).length > 0;
}

function detectPackageName(manifestFiles, gradleFiles, sourceFiles) {
  for (const f of gradleFiles) {
    const m =
      f.content.match(/namespace\s*=?\s*["']([^"']+)["']/) ||
      f.content.match(/applicationId\s*=?\s*["']([^"']+)["']/);
    if (m) return m[1];
  }
  for (const f of manifestFiles) {
    const m = f.content.match(/package\s*=\s*["']([^"']+)["']/);
    if (m) return m[1];
  }
  for (const f of sourceFiles) {
    const m = f.content.match(/^\s*package\s+([a-zA-Z0-9_.]+)/m);
    if (m) return m[1];
  }
  return 'לא זוהה';
}

function extractManifestComponents(manifestFiles) {
  const permissions = new Set();
  const activities = new Set();
  const services = new Set();
  const receivers = new Set();
  const providers = new Set();

  for (const f of manifestFiles) {
    const content = f.content || '';
    for (const m of content.matchAll(/<uses-permission[^>]*android:name\s*=\s*["']([^"']+)["']/g)) {
      permissions.add(m[1].replace(/^android\.permission\./, ''));
    }
    for (const m of content.matchAll(/<activity[^>]*android:name\s*=\s*["']([^"']+)["']/g)) {
      activities.add(m[1]);
    }
    for (const m of content.matchAll(/<service[^>]*android:name\s*=\s*["']([^"']+)["']/g)) {
      services.add(m[1]);
    }
    for (const m of content.matchAll(/<receiver[^>]*android:name\s*=\s*["']([^"']+)["']/g)) {
      receivers.add(m[1]);
    }
    for (const m of content.matchAll(/<provider[^>]*android:name\s*=\s*["']([^"']+)["']/g)) {
      providers.add(m[1]);
    }
  }

  return {
    permissions: [...permissions],
    activities: [...activities],
    services: [...services],
    receivers: [...receivers],
    providers: [...providers],
  };
}

function extractDependencies(gradleFiles) {
  const deps = new Set();
  for (const f of gradleFiles) {
    for (const m of f.content.matchAll(/(?:implementation|api|ksp|kapt|annotationProcessor)\s*\(?["']([^"']+)["']\)?/g)) {
      deps.add(m[1]);
    }
    for (const m of f.content.matchAll(/<PackageReference\s+Include\s*=\s*["']([^"']+)["']/g)) {
      deps.add(m[1]);
    }
    if (/firebase-firestore|com\.google\.firebase\.firestore/.test(f.content)) deps.add('Firebase Firestore');
    if (/firebase-database|com\.google\.firebase\.database/.test(f.content)) deps.add('Firebase Realtime DB');
    if (/androidx\.room|room-runtime/.test(f.content)) deps.add('AndroidX Room');
    if (/play-services-maps/.test(f.content)) deps.add('Google Maps');
    if (/work-runtime/.test(f.content)) deps.add('WorkManager');
    if (/recyclerview/.test(f.content)) deps.add('RecyclerView');
    if (/mlkit|com\.google\.mlkit/.test(f.content)) deps.add('Google ML Kit');
    if (/tensorflow\.lite|org\.tensorflow/.test(f.content)) deps.add('TensorFlow Lite');
    if (/mediapipe/.test(f.content)) deps.add('MediaPipe');
    if (/opencv/.test(f.content)) deps.add('OpenCV');
    if (/retrofit2/.test(f.content)) deps.add('Retrofit');
    if (/okhttp3/.test(f.content)) deps.add('OkHttp');
    if (/volley/.test(f.content)) deps.add('Volley');
    if (/generativeai|google\.genai|openai/.test(f.content)) deps.add('LLM SDK');
  }
  return [...deps].slice(0, 30);
}

/**
 * Deterministic static analysis of extracted Android/MAUI project text files.
 */
export function analyzeProjectStatic(files = [], assetList = [], projectName = 'AndroidProject') {
  const normalizedAssets = Array.isArray(assetList) ? assetList : [];
  const manifestFiles = files.filter((f) => /AndroidManifest\.xml$/i.test(f.path));
  const gradleFiles = files.filter((f) => /\.(gradle|gradle\.kts|toml|csproj)$/i.test(f.path));
  const codeFiles = files.filter((f) => /\.(java|kt|cs|py)$/i.test(f.path));
  const xmlFiles = files.filter((f) => /\.xml$/i.test(f.path) && !/AndroidManifest\.xml$/i.test(f.path));
  const layoutFiles = xmlFiles.filter((f) => /\/layout\//i.test(f.path));
  const menuFiles = xmlFiles.filter((f) => /\/menu\//i.test(f.path));
  const xamlFiles = files.filter((f) => /\.xaml$/i.test(f.path));

  const languages = [];
  if (codeFiles.some((f) => /\.java$/i.test(f.path))) languages.push('Java');
  if (codeFiles.some((f) => /\.kt$/i.test(f.path))) languages.push('Kotlin');
  if (codeFiles.some((f) => /\.cs$/i.test(f.path))) languages.push('C# (MAUI)');
  if (codeFiles.some((f) => /\.py$/i.test(f.path))) languages.push('Python (ML)');

  let uiFramework = 'XML Layouts';
  if (hasAny(codeFiles, /@Composable\b|setContent\s*\{/)) {
    uiFramework = 'Jetpack Compose';
  } else if (xamlFiles.length > 0 || languages.includes('C# (MAUI)')) {
    uiFramework = 'MAUI XAML';
  }

  const totalLines = files.reduce(
    (sum, f) => sum + (typeof f.content === 'string' ? f.content.split(/\r?\n/).length : 0),
    0
  );

  const manifest = extractManifestComponents(manifestFiles);
  const dependencies = extractDependencies(gradleFiles);
  const packageName = detectPackageName(manifestFiles, gradleFiles, codeFiles);

  // Screens detection
  const activityHits = findMatches(
    codeFiles,
    /\bclass\s+\w+\s*(?:extends|:)\s*(?:AppCompatActivity|ComponentActivity|FragmentActivity|Activity)\b/,
    12
  );
  const fragmentHits = findMatches(
    codeFiles,
    /\bclass\s+\w+\s*(?:extends|:)\s*(?:DialogFragment|BottomSheetDialogFragment|Fragment)\b/,
    12
  );
  const screenCount = Math.max(
    manifest.activities.length,
    activityHits.length
  ) + fragmentHits.length;

  // Events & permissions
  const listenerHits = findMatches(
    files,
    /(setOnClickListener|setOnItemClickListener|setOnCheckedChangeListener|addTextChangedListener|onOptionsItemSelected|onKeyDown|OnClickListener|setOnRefreshListener|android:onClick|onClick\s*=\s*\{|clickable\s*\{)/,
    8
  );
  const runtimePermHits = findMatches(
    codeFiles,
    /(requestPermissions|checkSelfPermission|ActivityResultContracts\.RequestPermission|RequestMultiplePermissions|onRequestPermissionsResult)/,
    6
  );

  // Dialogs & menus
  const dialogHits = findMatches(
    codeFiles,
    /(AlertDialog|DialogFragment|BottomSheetDialog|DatePickerDialog|TimePickerDialog|MaterialAlertDialogBuilder)/,
    6
  );

  // Crash risk hints (informational)
  const riskHits = findMatches(
    codeFiles,
    /(Thread\.sleep\(|StrictMode|allowMainThreadQueries|\bcatch\s*\([^)]*\)\s*\{\s*\})/,
    6
  );

  // AI (Section 5)
  const llmHits = findMatches(
    files,
    /(generativelanguage\.googleapis|GenerativeModel|com\.google\.ai\.client|openai|responseSchema|response_format|JSONObject|gson\.fromJson|moshi)/i,
    6
  );
  const preTrainedHits = findMatches(
    files,
    /(mlkit|com\.google\.mlkit|mediapipe|opencv|org\.tensorflow|Interpreter\(|ImageLabeling|TextRecognition|ObjectDetection|FaceDetection)/i,
    6
  );
  const hasTfliteAsset = normalizedAssets.some((a) => /\.tflite$|\.task$/i.test(a));
  const aiAgentHits = findMatches(
    files,
    /(functionDeclaration|tool_call|function_call|FunctionCall|agent\b.*tool)/i,
    6
  );
  const mlTrainingHits = findMatches(
    files,
    /(sklearn|tensorflow\.keras|torch\.nn|model\.fit|tflite_convert|TFLiteConverter)/i,
    6
  );
  const teachableMachineWarning = hasAny(files, /teachablemachine|teachable\s*machine/i);

  // Section 6 Core Topics
  const sec6 = [];
  const workHits = findMatches(
    files,
    /(WorkManager|OneTimeWorkRequest|PeriodicWorkRequest|extends\s+Worker\b|:\s*Worker\b|JobScheduler|JobService)/,
    6
  );
  if (workHits.length) sec6.push({ topicNumber: 1, name: 'JobScheduler / WorkManager', status: 'pass', evidence: workHits });

  const rvHits = findMatches(
    files,
    /(RecyclerView|ListAdapter|ViewHolder|androidx\.recyclerview)/,
    6
  );
  if (rvHits.length) sec6.push({ topicNumber: 2, name: 'RecyclerView', status: 'pass', evidence: rvHits });

  const downloadHits = findMatches(
    files,
    /(Retrofit|OkHttpClient|HttpURLConnection|Volley|JsonObjectRequest|@GET\b|fetch\()/,
    6
  );
  if (downloadHits.length) sec6.push({ topicNumber: 3, name: 'הורדת נתוני מידע (לא מדיה) ושימוש בהם', status: 'pass', evidence: downloadHits, note: 'בתשפ"ח יועבר לסעיף 10' });

  const serviceHits = findMatches(
    codeFiles,
    /\bclass\s+\w+\s*(?:extends|:)\s*(?:Service|IntentService|JobIntentService|ForegroundService)\b|startForegroundService|startService\(/,
    6
  );
  const mediaPlayerOnly =
    serviceHits.length > 0 &&
    hasAny(codeFiles, /MediaPlayer/) &&
    !hasAny(codeFiles, /(NotificationChannel|AlarmManager|Sensor|Location|Temperature|Socket|Bluetooth|Database|Firestore|Room)/);
  if (serviceHits.length || manifest.services.length) {
    sec6.push({
      topicNumber: 4,
      name: 'מחלקת Service משמעותית',
      status: mediaPlayerOnly ? 'partial' : 'pass',
      evidence: serviceHits.length ? serviceHits : manifestFiles.map((m) => ({ file: m.path, line: 1, snippet: manifest.services.join(', ') })),
      note: mediaPlayerOnly ? 'אזהרה: שימוש ב-MediaPlayer בלבד אינו מספק דרישה זו' : undefined,
    });
  }

  const complexDbHits = findMatches(
    codeFiles,
    /(@Relation|@Embedded|\bJOIN\b|\bGROUP\s+BY\b|ForeignKey|manyToMany|junction)/i,
    6
  );
  if (complexDbHits.length) sec6.push({ topicNumber: 5, name: 'מסד נתונים עם יחסים מורכבים ו-DAO מתקדם', status: 'pass', evidence: complexDbHits });

  const providerClassHits = findMatches(
    codeFiles,
    /\bclass\s+\w+\s*(?:extends|:)\s*ContentProvider\b/,
    6
  );
  if (providerClassHits.length) {
    const inManifest = manifest.providers.length > 0;
    sec6.push({
      topicNumber: 6,
      name: 'כתיבת ContentProvider',
      status: inManifest ? 'pass' : 'partial',
      evidence: providerClassHits,
      note: inManifest ? 'מוגדר כ-<provider> ב-Manifest' : 'חסרה הגדרה של <provider> ב-AndroidManifest.xml',
    });
  }

  const vpHits = findMatches(files, /(ViewPager2?|FragmentStateAdapter|FragmentPagerAdapter)/, 6);
  if (vpHits.length) sec6.push({ topicNumber: 7, name: 'ViewPager + Fragment', status: 'pass', evidence: vpHits, note: 'בתשפ"ח יבוטל' });

  const threadHits = findMatches(
    codeFiles,
    /(new\s+Thread\(|ExecutorService|Executors\.|Handler\(|Looper\.getMainLooper|Task\.Run|Dispatchers\.IO|viewModelScope\.launch)/,
    6
  );
  if (threadHits.length) sec6.push({ topicNumber: 8, name: 'Thread / Handler (או Task / Coroutines)', status: 'pass', evidence: threadHits });

  if (languages.includes('C# (MAUI)')) {
    const invokeHits = findMatches(codeFiles, /(\.Invoke\(|event\s+EventHandler)/, 4);
    if (invokeHits.length) sec6.push({ topicNumber: 9, name: 'MAUI: Invoke / Events', status: 'pass', evidence: invokeHits });
    const bindHits = findMatches(files, /(IValueConverter|DataBinding|Binding\s+|ViewBinding)/, 4);
    if (bindHits.length) sec6.push({ topicNumber: 10, name: 'MAUI: DataBinding / Converter / ViewBinding', status: 'pass', evidence: bindHits });
    const obsHits = findMatches(files, /(ObservableCollection|CollectionView)/, 4);
    if (obsHits.length) sec6.push({ topicNumber: 11, name: 'MAUI: ObservableCollection + CollectionView', status: 'pass', evidence: obsHits });
  }

  const mvvmHits = findMatches(
    codeFiles,
    /(extends\s+ViewModel|:\s*ViewModel|MutableLiveData|LiveData<|StateFlow|Repository\b|ViewModelProvider|AndroidViewModel)/,
    6
  );
  if (mvvmHits.length >= 2) {
    sec6.push({ topicNumber: 12, name: 'MVVM / MVC מקיף בפרויקט', status: 'pass', evidence: mvvmHits });
  }

  // Section 7 Database
  const roomHits = findMatches(files, /(@Database|@Entity|@Dao|RoomDatabase|Room\.databaseBuilder|SQLiteOpenHelper|SQLiteDatabase)/, 6);
  const firestoreHits = findMatches(files, /(FirebaseFirestore|collection\(|addSnapshotListener|com\.google\.firebase\.firestore)/, 6);
  const rtdbHits = findMatches(files, /(FirebaseDatabase|DatabaseReference|addValueEventListener|addChildEventListener|ValueEventListener)/, 6);
  const mysqlHits = findMatches(files, /(jdbc:mysql|MySqlConnection|mysql|Room.*Remote|supabase)/i, 6);
  const dbWriteHits = findMatches(
    codeFiles,
    /(@Insert|@Update|@Delete|\.insert\(|\.update\(|\.delete\(|\.setValue\(|\.push\(|\.set\(|\.add\(|\.put\(|INSERT\s+INTO|UPDATE\s+\w+\s+SET|db\.execSQL)/i,
    6
  );
  const dbReadHits = findMatches(
    codeFiles,
    /(@Query|SELECT\s+|\.rawQuery\(|\.query\(|\.get\(\)|\.addValueEventListener|\.addSnapshotListener|\.addListenerForSingleValueEvent|getAll|observe\()/i,
    6
  );
  const remoteSyncHits = findMatches(
    codeFiles,
    /(addSnapshotListener|addValueEventListener|addChildEventListener|SnapshotListener|ValueEventListener)/,
    6
  );

  const hasLocalDb = roomHits.length > 0;
  const hasRemoteDb = firestoreHits.length > 0 || rtdbHits.length > 0 || mysqlHits.length > 0;
  const hasSharedPrefsOnly =
    !hasLocalDb && !hasRemoteDb && hasAny(codeFiles, /SharedPreferences/);

  const dbTypes = [];
  if (firestoreHits.length) dbTypes.push('Firebase Firestore');
  if (rtdbHits.length) dbTypes.push('Firebase Realtime Database');
  if (roomHits.some((h) => /Room|@Dao|@Entity|@Database/.test(h.snippet))) dbTypes.push('Room (SQLite)');
  else if (roomHits.length) dbTypes.push('SQLite');
  if (mysqlHits.length) dbTypes.push('MySQL / Remote SQL');

  const grantsTwoSection10Credits =
    hasRemoteDb && dbReadHits.length > 0 && dbWriteHits.length > 0 && remoteSyncHits.length > 0;

  // Section 9 Topics
  const sec9 = [];
  const s9Checks = [
    [1, /SurfaceView|SurfaceHolder/],
    [2, /AlarmManager/],
    [3, /extends\s+(?:View|Drawable|IDrawable)\b|:\s*(?:View|Drawable|IDrawable)\b|onDraw\s*\(\s*Canvas/],
    [4, /(GoogleMap|SupportMapFragment|OnMapReadyCallback|MapView|osmdroid|LatLng)/],
    [5, /(LocationListener|FusedLocationProviderClient|requestLocationUpdates|Sensor\.TYPE_ACCELEROMETER|TYPE_GYROSCOPE)/],
    [6, /(BluetoothAdapter|BluetoothDevice|BluetoothSocket|BluetoothGatt)/],
    [7, /(NfcAdapter|NdefMessage|TagTechnology)/],
    [8, /(ServerSocket|Socket\(|WebSocket|DatagramSocket|WifiP2pManager)/],
    [9, /(@RestController|express\(\)|FastAPI|Flask\(|http\.createServer|app\.post\()/],
    [10, /(minimax|dijkstra|aStar|AStar|alphaBeta|heuristic|PathFinder|calculateOptimal|computeScore|predictIrrigation|recommend)/i],
    [11, /(mlkit|tensorflow|opencv|mediapipe|AudioRecord|ImageAnalysis|BarcodeScanning|FaceDetector)/i],
    [12, /(addSnapshotListener|ValueEventListener|roomId|lobby|multiplayer|players|concurrent|runTransaction)/i],
  ];
  for (const [num, regex] of s9Checks) {
    const def = SECTION_9_TOPICS.find((t) => t.number === num);
    const hits = findMatches(files, regex, 5);
    if (hits.length > 0) {
      // Special check: AlarmManager + Notification for topic 2
      if (num === 2 && !hasAny(files, /NotificationCompat|NotificationManager|NotificationChannel/)) {
        sec9.push({ topicNumber: num, name: def.name, status: 'partial', evidence: hits, note: 'נמצא AlarmManager, יש לוודא שילוב Notification' });
      } else {
        sec9.push({ topicNumber: num, name: def.name, status: 'pass', evidence: hits });
      }
    }
  }

  // Section 10 Topics
  const sec10 = [];
  const s10Checks = [
    [1, /(BroadcastReceiver|sendBroadcast|FirebaseMessagingService|LocalBroadcastManager)/],
    [2, /SharedPreferences|PreferenceManager|getSharedPreferences/],
    [3, /(MediaStore\.ACTION_IMAGE_CAPTURE|ImageCapture|GetContent|TakePicture|ACTION_PICK|CameraX)/],
    [4, /extends\s+AsyncTask|:\s*AsyncTask/],
    [5, /(AudioRecord|MediaRecorder|RECORD_AUDIO)/],
    [6, /(LocationManager|GPS_PROVIDER|FusedLocationProviderClient|ACCESS_FINE_LOCATION)/],
    [7, /(ActivityResultContracts|registerForActivityResult|ActivityResultLauncher)/],
    [8, /CountDownTimer/],
    [9, /TextToSpeech/],
    [10, /(SpeechRecognizer|RecognizerIntent|ACTION_RECOGNIZE_SPEECH)/],
    [11, /(SensorManager|SensorEventListener|getDefaultSensor)/],
    [12, /(CalendarContract|CalendarView|Calendar\.getInstance.*filter|DatePicker)/],
    [13, /getContentResolver\s*\(\s*\)\s*\.\s*(?:query|insert|update|delete)/],
  ];
  for (const [num, regex] of s10Checks) {
    const def = SECTION_10_TOPICS.find((t) => t.number === num);
    const hits = findMatches(files, regex, 5);
    if (hits.length > 0) {
      sec10.push({ topicNumber: num, name: def.name, status: 'pass', evidence: hits });
    }
  }

  // OOP, Data Structures & Conventions
  const customClassHits = findMatches(codeFiles, /\b(?:public\s+)?(?:abstract\s+|data\s+|sealed\s+)?class\s+[A-Z]\w*/g, 40);
  const inheritanceHits = findMatches(
    codeFiles,
    /\bclass\s+\w+\s+(?:extends|implements)\s+(?!AppCompatActivity|Fragment|Service|BroadcastReceiver|Worker|ViewModel|RecyclerView)\w+/,
    10
  );
  const dataStructHits = findMatches(
    codeFiles,
    /\b(ArrayList|LinkedList|HashMap|TreeMap|LinkedHashMap|HashSet|TreeSet|PriorityQueue|Queue|Stack|mutableListOf|mutableMapOf|mutableSetOf|Dictionary<|List<)/,
    10
  );
  const commentLines = codeFiles.reduce((acc, f) => {
    const lines = (f.content || '').split(/\r?\n/);
    return acc + lines.filter((l) => /^\s*(\/\/|\/\*|\*)/.test(l)).length;
  }, 0);
  const codeLines = codeFiles.reduce(
    (acc, f) => acc + (f.content || '').split(/\r?\n/).length,
    0
  );
  const commentRatio = codeLines > 0 ? Math.round((commentLines / codeLines) * 100) : 0;
  const hasAttributionComments = hasAny(codeFiles, /(generated by ai|chatgpt|gemini|claude|stackoverflow|copied from|נוצר ע"י|נעזרתי ב|מקור:)/i);

  const hasComplexLogic =
    codeLines >= 180 ||
    customClassHits.length >= 4 ||
    sec9.some((t) => t.topicNumber === 10);

  return {
    projectName,
    packageName,
    languages: languages.length ? languages : ['לא זוהה'],
    uiFramework,
    totalFiles: files.length,
    codeFileCount: codeFiles.length,
    xmlFileCount: xmlFiles.length,
    totalLines,
    codeLines,
    commentRatio,
    hasAttributionComments,
    screenCount,
    layoutCount: layoutFiles.length,
    menuCount: menuFiles.length,
    manifest,
    dependencies,
    assetHighlights: normalizedAssets.filter((a) => /\.tflite$|\.task$|\.csv$|\.onnx$|\.json$/i.test(a)).slice(0, 15),
    checks: {
      hasManifest: manifestFiles.length > 0,
      manifestPath: manifestFiles[0]?.path || 'AndroidManifest.xml',
      hasComplexLogic,
      hasMultipleScreens: screenCount >= 2 || layoutFiles.length >= 2,
      hasEvents: listenerHits.length > 0,
      hasRuntimePermissions: runtimePermHits.length > 0,
      hasDialogs: dialogHits.length > 0,
      hasMenus: menuFiles.length > 0 || hasAny(codeFiles, /onCreateOptionsMenu|PopupMenu|NavigationView/),
      hasCrashRisks: riskHits.length > 0,
      crashRiskEvidence: riskHits,
      activityEvidence: activityHits,
      fragmentEvidence: fragmentHits,
      listenerEvidence: listenerHits,
      runtimePermEvidence: runtimePermHits,
      dialogEvidence: dialogHits,
      inheritanceCount: inheritanceHits.length,
      customClassCount: customClassHits.length,
      dataStructuresEvidence: dataStructHits,
      hasMvvm: mvvmHits.length >= 2,
    },
    aiDetection: {
      llmHits,
      preTrainedHits,
      hasTfliteAsset,
      aiAgentHits,
      mlTrainingHits,
      teachableMachineWarning,
      detectedAny:
        llmHits.length > 0 ||
        preTrainedHits.length > 0 ||
        hasTfliteAsset ||
        aiAgentHits.length > 0 ||
        mlTrainingHits.length > 0,
    },
    section6Detected: sec6,
    database: {
      hasRealDb: hasLocalDb || hasRemoteDb,
      hasLocalDb,
      hasRemoteDb,
      dbTypes,
      hasRead: dbReadHits.length > 0,
      hasWrite: dbWriteHits.length > 0,
      isRemoteSync: hasRemoteDb && remoteSyncHits.length > 0,
      grantsTwoSection10Credits,
      hasSharedPrefsOnly,
      evidence: [...firestoreHits, ...rtdbHits, ...roomHits, ...mysqlHits].slice(0, 6),
      readEvidence: dbReadHits.slice(0, 4),
      writeEvidence: dbWriteHits.slice(0, 4),
    },
    section9Detected: sec9,
    section10Detected: sec10,
  };
}

/**
 * Computes the official Ministry of Education gate verdict deterministically
 * from structured rubric fields so banner and detail rows always agree.
 */
export function enforceRubricVerdict(report) {
  const mandatoryPass = (report.mandatoryGate || []).every(
    (item) => item.status === 'pass' || item.status === 'manual'
  );
  const s6Passed = (report.section6Core?.detectedTopics || []).filter(
    (t) => t.status === 'pass'
  ).length;
  const aiCounts = Boolean(report.section5AI?.detected && report.section5AI?.countsAsSection6);
  const effectiveS6 = s6Passed + (aiCounts ? 1 : 0);

  const dbPass =
    report.section7Database?.status === 'pass' &&
    report.section7Database?.hasRead &&
    report.section7Database?.hasWrite;

  const bonusCredits =
    report.section7Database?.grantsTwoSection10Credits ? 2 : 0;

  const s9Passed = (report.section8Advanced?.section9Topics || []).filter(
    (t) => t.status === 'pass'
  ).length;
  const s10Passed = (report.section8Advanced?.section10Topics || []).filter(
    (t) => t.status === 'pass'
  ).length;
  const effectiveS10 = s10Passed + bonusCredits;

  const option1 = s9Passed >= 3;
  const option2 = s9Passed >= 2 && effectiveS10 >= 2;
  const s8Pass = option1 || option2;

  let verdict = 'pass_5_units';
  let verdictTitle = 'עומד בתקן 5 יח"ל (תשפ"ז)';
  if (!mandatoryPass) {
    verdict = 'fail_mandatory';
    verdictTitle = 'חסרה דרישת חובה (סעיפים 1–4) — סכנת פסילה';
  } else if (effectiveS6 < 2 || !dbPass || !s8Pass) {
    verdict = 'risk_3_units';
    verdictTitle = 'בסיכון לירידה לרמת 3 יח"ל — חסרות דרישות 5 יח"ל';
  }

  return {
    ...report,
    verdict,
    verdictTitle,
    section6Core: {
      ...report.section6Core,
      passedCount: s6Passed,
      effectiveCountWithAI: effectiveS6,
      requiredCount: 2,
      status: effectiveS6 >= 2 ? 'pass' : effectiveS6 === 1 ? 'partial' : 'fail',
    },
    section8Advanced: {
      ...report.section8Advanced,
      remoteDbBonusCredits: bonusCredits,
      optionMet: option1 ? 'option1' : option2 ? 'option2' : 'none',
      status: s8Pass ? 'pass' : s9Passed >= 1 ? 'partial' : 'fail',
    },
  };
}

/**
 * Deterministic rubric report fallback if Gemini API is unavailable.
 */
export function buildDeterministicRubricFallback(s) {
  const aiTrack = s.aiDetection.mlTrainingHits.length
    ? 'נתיב 4: אימון מודל מותאם אישית'
    : s.aiDetection.aiAgentHits.length
    ? 'נתיב 3: סוכן AI בזמן ריצה'
    : s.aiDetection.preTrainedHits.length || s.aiDetection.hasTfliteAsset
    ? 'נתיב 2: מודל מוכן מראש (Pre-Trained)'
    : s.aiDetection.llmHits.length
    ? 'נתיב 1: אינטגרציית LLM API'
    : null;

  const mandatoryGate = [
    {
      id: 1,
      title: MANDATORY_ITEMS[0].title,
      status: s.checks.hasManifest ? 'manual' : 'fail',
      explanation: s.checks.hasManifest
        ? `זוהה מבנה אנדרואיד תקין (${s.languages.join(', ')}). חובה לאמת הרצה חלקה ללא קריסות באמולטור או בטלפון בזמן הבחינה.`
        : 'לא נמצא קובץ AndroidManifest.xml תקין בפרויקט שהועלה.',
      evidenceFiles: s.checks.hasManifest ? [s.checks.manifestPath || 'AndroidManifest.xml'] : [],
    },
    {
      id: 2,
      title: MANDATORY_ITEMS[1].title,
      status: s.checks.hasComplexLogic ? 'pass' : 'partial',
      explanation: s.checks.hasComplexLogic
        ? `זוהו ${s.checks.customClassCount} מחלקות ו-${s.codeLines} שורות קוד המעידות על לוגיקה בהיקף מתאים לבחינה.`
        : 'היקף הקוד קטן יחסית — מומלץ להעשיר את הלוגיקה העסקית והאלגוריתמית.',
      evidenceFiles: uniqueFiles(s.database.evidence).slice(0, 2),
    },
    {
      id: 3,
      title: MANDATORY_ITEMS[2].title,
      status: s.checks.hasMultipleScreens ? 'pass' : 'fail',
      explanation: s.checks.hasMultipleScreens
        ? `זוהו ${s.screenCount} מסכים/רכיבי תצוגה ו-${s.layoutCount} קבצי פריסה (Layout).`
        : 'לא זוהו מספיק מסכים נפרדים (Activities / Fragments) בפרויקט.',
      evidenceFiles: uniqueFiles([...(s.checks.activityEvidence || []), ...(s.checks.fragmentEvidence || [])]).slice(0, 4),
    },
    {
      id: 4,
      title: MANDATORY_ITEMS[3].title,
      status: s.checks.hasEvents ? 'pass' : 'partial',
      explanation: s.checks.hasEvents
        ? `זוהו מאזינים ואירועי ממשק${s.checks.hasRuntimePermissions ? ' כולל בקשת הרשאות זמן-ריצה' : ' (כדאי לוודא טיפול בהרשאות זמן-ריצה אם נדרשות)'}.`
        : 'לא זוהו מאזינים לאירועים בקוד.',
      evidenceFiles: uniqueFiles([...s.checks.listenerEvidence, ...s.checks.runtimePermEvidence]).slice(0, 3),
    },
  ];

  const section5AI = {
    detected: s.aiDetection.detectedAny,
    validTrack: aiTrack,
    countsAsSection6: Boolean(aiTrack && !s.aiDetection.teachableMachineWarning),
    status: s.aiDetection.teachableMachineWarning
      ? 'partial'
      : aiTrack
      ? 'pass'
      : 'fail',
    explanation: s.aiDetection.teachableMachineWarning
      ? 'זוהה אזכור ל-Teachable Machine — לפי המחוון שימוש בו ללא כתיבת קוד אימון אלגוריתמי אינו קביל.'
      : aiTrack
      ? `זוהה ${aiTrack}. בתשפ"ז נתיב זה יכול להחליף נושא מסעיף 6.`
      : 'לא זוהתה אינטגרציית AI בקוד. בתשפ"ז הדרישה אופציונלית ויכולה להחליף נושא מסעיף 6.',
    evidenceFiles: uniqueFiles([
      ...s.aiDetection.llmHits,
      ...s.aiDetection.preTrainedHits,
      ...s.aiDetection.aiAgentHits,
      ...s.aiDetection.mlTrainingHits,
    ]).slice(0, 4),
    futureNote2027_2028: 'לתשומת לב: החל מתשפ"ח סעיף 5 (AI) יהפוך לדרישת חובה עבור 5 יח"ל.',
  };

  const section6Core = {
    passedCount: s.section6Detected.filter((t) => t.status === 'pass').length,
    effectiveCountWithAI: s.section6Detected.filter((t) => t.status === 'pass').length,
    requiredCount: 2,
    status: 'pass',
    detectedTopics: s.section6Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      explanation: t.note || `זוהתה תשתית ומימוש של ${t.name} בקוד הפרויקט.`,
      evidenceFiles: uniqueFiles(t.evidence || []).slice(0, 4),
      note: t.note || '',
    })),
  };

  const dbStatus =
    s.database.hasRealDb && s.database.hasRead && s.database.hasWrite
      ? 'pass'
      : s.database.hasRealDb
      ? 'partial'
      : 'fail';

  const section7Database = {
    status: dbStatus,
    dbType: s.database.dbTypes.length ? s.database.dbTypes.join(' + ') : s.database.hasSharedPrefsOnly ? 'SharedPreferences בלבד (לא קביל כ-DB!)' : 'לא זוהה בסיס נתונים',
    hasRead: s.database.hasRead,
    hasWrite: s.database.hasWrite,
    isRemoteSync: s.database.isRemoteSync,
    grantsTwoSection10Credits: s.database.grantsTwoSection10Credits,
    explanation: s.database.hasRealDb
      ? s.database.grantsTwoSection10Credits
        ? `זוהה בסיס נתונים מרוחק (${s.database.dbTypes.join(', ')}) עם כתיבה, קריאה ועדכון סינכרוני — לכן מזכה בנוסף גם ב-2 נושאים מסעיף 10!`
        : `זוהה בסיס נתונים (${s.database.dbTypes.join(', ')}). קריאה: ${s.database.hasRead ? 'כן' : 'לא זוהה'}, כתיבה: ${s.database.hasWrite ? 'כן' : 'לא זוהה'}.`
      : s.database.hasSharedPrefsOnly
      ? 'SharedPreferences אינו נחשב בסיס נתונים במחוון! חובה להוסיף Room/SQLite או Firebase/MySQL.'
      : 'לא זוהה שימוש בבסיס נתונים אמיתי (Room / SQLite / Firebase / MySQL).',
    evidenceFiles: uniqueFiles([...s.database.evidence, ...s.database.readEvidence, ...s.database.writeEvidence]).slice(0, 4),
  };

  const section8Advanced = {
    status: 'pass',
    optionMet: 'none',
    remoteDbBonusCredits: s.database.grantsTwoSection10Credits ? 2 : 0,
    section9Topics: s.section9Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      explanation: t.note || `זוהה מימוש של ${t.name}.`,
      evidenceFiles: uniqueFiles(t.evidence || []).slice(0, 3),
    })),
    section10Topics: s.section10Detected.map((t) => ({
      topicNumber: t.topicNumber,
      name: t.name,
      status: t.status,
      explanation: `זוהה שימוש ב-${t.name}.`,
      evidenceFiles: uniqueFiles(t.evidence || []).slice(0, 3),
    })),
    explanation: `נמצאו ${s.section9Detected.length} נושאים מסעיף 9 ו-${s.section10Detected.length} נושאים מסעיף 10${s.database.grantsTwoSection10Credits ? ' (+2 זיכוי אוטומטי בזכות DB מרוחק סינכרוני)' : ''}.`,
  };

  const qualityMetrics = [
    {
      id: 11,
      title: QUALITY_METRICS[0].title,
      rating: s.checks.customClassCount >= 7 && s.section9Detected.length >= 2 ? 'strong' : s.checks.hasComplexLogic ? 'moderate' : 'weak',
      explanation: `הפרויקט כולל ${s.checks.customClassCount} מחלקות ו-${s.codeLines} שורות קוד.`,
      evidenceFiles: [],
    },
    {
      id: 12,
      title: QUALITY_METRICS[1].title,
      rating: s.checks.hasMvvm || s.checks.inheritanceCount >= 2 ? 'strong' : 'moderate',
      explanation: `זוהו ${s.checks.inheritanceCount} קשרי ירושה/ממשק${s.checks.hasMvvm ? ' ותבנית הפרדת שכבות (MVVM/Repository)' : ''}.`,
      evidenceFiles: [],
    },
    {
      id: 13,
      title: QUALITY_METRICS[2].title,
      rating: s.checks.hasDialogs && s.checks.hasMenus ? 'strong' : s.checks.hasDialogs || s.checks.hasMenus ? 'moderate' : 'weak',
      explanation: `תפריטים: ${s.checks.hasMenus ? 'קיים' : 'לא זוהה'} · תיבות דו-שיח: ${s.checks.hasDialogs ? 'קיים' : 'לא זוהה'}.`,
      evidenceFiles: uniqueFiles(s.checks.dialogEvidence).slice(0, 3),
    },
    {
      id: 14,
      title: QUALITY_METRICS[3].title,
      rating: s.commentRatio >= 8 ? 'strong' : s.commentRatio >= 3 ? 'moderate' : 'weak',
      explanation: `יחס הערות ותיעוד: כ-${s.commentRatio}% משורות הקוד. ${s.hasAttributionComments ? 'נמצא אזכור/תיעוד למקורות קוד.' : 'מומלץ לסמן במפורש כל קטע קוד שנלקח מהאינטרנט או מ-AI.'}`,
      evidenceFiles: [],
    },
    {
      id: 15,
      title: QUALITY_METRICS[4].title,
      rating: s.checks.dataStructuresEvidence.length >= 3 ? 'strong' : s.checks.dataStructuresEvidence.length >= 1 ? 'moderate' : 'weak',
      explanation: s.checks.dataStructuresEvidence.length
        ? 'נמצא שימוש במבני נתונים מותאמים (רשימות/מפות/קבוצות).'
        : 'מומלץ להשתמש במבני נתונים מתקדמים המתאימים לבעיה (ArrayList, Map, Set).',
      evidenceFiles: uniqueFiles(s.checks.dataStructuresEvidence).slice(0, 3),
    },
    {
      id: 16,
      title: QUALITY_METRICS[5].title,
      rating: s.section6Detected.length >= 2 && s.section9Detected.length >= 2 ? 'strong' : 'moderate',
      explanation: 'יש לוודא שכל רכיב טכני שנבחר משרת צורך ממשי וברור בתוך תחום הפרויקט.',
      evidenceFiles: [],
    },
  ];

  const baseScore = Math.min(
    94,
    Math.max(
      25,
      (s.checks.hasManifest ? 20 : 0) +
        (s.checks.hasMultipleScreens ? 15 : 5) +
        (s.database.hasRealDb && s.database.hasRead && s.database.hasWrite ? 20 : 0) +
        Math.min(20, s.section6Detected.length * 8) +
        Math.min(19, s.section9Detected.length * 7 + s.section10Detected.length * 2)
    )
  );

  const raw = {
    overallSummary: `ניתוח בסיסי של הפרויקט "${s.projectName}" (${s.packageName}): זוהו ${s.screenCount} מסכים, ${s.section6Detected.length} נושאי ליבה מסעיף 6, ${s.section9Detected.length} נושאים מסעיף 9 ו-${s.section10Detected.length} נושאים מסעיף 10.`,
    mandatoryGate,
    section5AI,
    section6Core,
    section7Database,
    section8Advanced,
    qualityMetrics,
    bonusPotential: {
      eligible: s.section9Detected.length >= 3 || s.aiDetection.detectedAny,
      estimatedPoints: s.section9Detected.length >= 3 && s.aiDetection.detectedAny ? 8 : s.section9Detected.length >= 3 ? 5 : 2,
      reason: 'בונוס (עד 10 נק׳) ניתן עבור מורכבות חריגה, הרחבות מרובות, אלגוריתמים מתקדמים או שילוב AI מעבר לדרישות הבסיס.',
    },
    estimatedCodeReadinessScore: baseScore,
    actionItems: [
      ...(s.checks.hasRuntimePermissions
        ? []
        : [{ priority: 'important', title: 'אימות הרשאות זמן-ריצה', description: 'וודא שכל הרשאה מסוכנת (מיקום, מצלמה, התראות) מבוקשת בזמן ריצה ולא רק ב-Manifest.', rubricRef: 'סעיף 4' }]),
      ...(!s.hasAttributionComments
        ? [{ priority: 'important', title: 'תיעוד מקורות קוד ו-AI', description: 'לפי המחוון, יש לתעד בצורה ברורה כל קטע קוד שנלקח מהרשת או נוצר ע"י בינה מלאכותית.', rubricRef: 'סעיף 14 והנחיות למורה' }]
        : []),
      ...(!s.aiDetection.detectedAny
        ? [{ priority: 'bonus', title: 'שקול הוספת מרכיב AI (הכנה לתשפ"ח)', description: 'בתשפ"ז נתיב AI יכול להחליף נושא מסעיף 6 ולזכות בבונוס; מתשפ"ח יהפוך לחובה.', rubricRef: 'סעיף 5' }]
        : []),
    ],
  };

  return enforceRubricVerdict(raw);
}

/**
 * Deterministic fallback question bank grounded in actual uploaded files (5 × 5 = 25).
 */
export function buildDeterministicQuizFallback(s, files = []) {
  const codeFiles = files.filter((f) => /\.(java|kt|cs)$/i.test(f.path));
  const fName = (idx, fallback = 'AndroidManifest.xml') =>
    codeFiles.length > 0 ? codeFiles[idx % codeFiles.length].path : fallback;
  const short = (p) => (p ? p.split('/').pop() || p : '');
  const extractMeta = (filePath) => {
    const f = files.find((item) => item.path === filePath);
    if (!f) return { cls: short(filePath).replace(/\.[^.]+$/, ''), method: 'onCreate' };
    const clsMatch = f.content.match(/\b(?:class|interface|object)\s+([A-Z]\w*)/);
    const methodMatch = f.content.match(/\b(?:public|private|protected|override|fun)\s+(?:[\w<>?\[\]]+\s+)?([a-z][a-zA-Z0-9_]{3,})\s*\(/);
    return {
      cls: clsMatch ? clsMatch[1] : short(filePath).replace(/\.[^.]+$/, ''),
      method: methodMatch ? methodMatch[1] : 'onCreate',
    };
  };

  const manifestPath = files.find((f) => /AndroidManifest\.xml$/i.test(f.path))?.path || 'AndroidManifest.xml';
  const mainActPath = s.checks.activityEvidence?.[0]?.file || fName(0);
  const secondActPath = s.checks.activityEvidence?.[1]?.file || fName(1);
  const dbFile = s.database.evidence[0]?.file || fName(0);
  const s6File = s.section6Detected[0]?.evidence?.[0]?.file || fName(1);
  const s9File = s.section9Detected[0]?.evidence?.[0]?.file || fName(2);
  const s10File = s.section10Detected[0]?.evidence?.[0]?.file || fName(3);

  const mainMeta = extractMeta(mainActPath);
  const secondMeta = extractMeta(secondActPath);
  const dbMeta = extractMeta(dbFile);
  const s6Meta = extractMeta(s6File);
  const s9Meta = extractMeta(s9File);
  const s10Meta = extractMeta(s10File);
  const permList = s.manifest.permissions.slice(0, 3).join(', ');
  const actList = s.manifest.activities.slice(0, 4).join(', ');

  const byLevel = {
    level1: [
      {
        question: `הסבר מהו תפקידו של הקובץ ${short(manifestPath)} בפרויקט "${s.projectName}", ומנה שני רכיבים מרכזיים שהגדרת בו (Activities / Services / Receivers).`,
        category: 'מבנה והגדרות אנדרואיד',
        rubricRef: 'שליטה בקוד · 25%',
        relatedFile: manifestPath,
        codeSymbolOrLine: 'AndroidManifest.xml',
        hint: 'בדוק את תגיות <activity>, <service>, <receiver> ו-<uses-permission>.',
        modelAnswer: 'קובץ AndroidManifest.xml מגדיר למערכת ההפעלה את זהות האפליקציה, כל הרכיבים (Activities/Services/Receivers/Providers), מסך הפתיחה וההרשאות שהאפליקציה דורשת.',
        keyPoints: ['הצהרה על מסכים ורכיבי מערכת', 'הרשאות שימוש (permissions)', 'הגדרת מסך הכניסה (LAUNCHER)'],
      },
      {
        question: `אילו מסכים קיימים בפרויקט${actList ? ` (למשל ${actList})` : ''}, ומה התפקיד של כל אחד מהם בזרימת המשתמש?`,
        category: 'ארכיטקטורת מסכים',
        rubricRef: 'דרישת חובה 3',
        relatedFile: manifestPath,
        codeSymbolOrLine: actList || 'Activities',
        hint: 'ספור את המסכים הרשומים ב-Manifest ותאר מאיזה מסך מגיעים לכל אחד.',
        modelAnswer: `בפרויקט זוהו ${s.screenCount} מסכים/רכיבי תצוגה. יש לתאר את מסך הבית, מסכי המשנה והמעבר ביניהם.`,
        keyPoints: ['שמות כל המסכים', 'תפקיד כל מסך', 'סדר המעברים ביניהם'],
      },
      {
        question: `מהו שם החבילה (Package / Namespace) של האפליקציה (${s.packageName}), ומדוע חשוב לבחור שם ייחודי?`,
        category: 'מבנה פרויקט',
        rubricRef: 'שליטה בקוד · 25%',
        relatedFile: manifestPath,
        codeSymbolOrLine: s.packageName,
        hint: 'השם מופיע בראש קבצי הקוד ובקובץ build.gradle.',
        modelAnswer: `שם החבילה הוא ${s.packageName}. הוא משמש כמזהה ייחודי לאפליקציה במכשיר ובחנות האפליקציות ומונע התנגשויות עם אפליקציות אחרות.`,
        keyPoints: ['זיהוי שם החבילה המדויק', 'הייחודיות במערכת אנדרואיד', 'ארגון המחלקות'],
      },
      {
        question: `ציין שתי הרשאות המופיעות בפרויקט${permList ? ` (מתוך: ${permList})` : ''} והסבר איזו פונקציונליות באפליקציה נכשלת בלעדיהן.`,
        category: 'הרשאות מערכת',
        rubricRef: 'דרישת חובה 4',
        relatedFile: manifestPath,
        codeSymbolOrLine: permList || 'uses-permission',
        hint: 'הסתכל על תגיות uses-permission ב-Manifest.',
        modelAnswer: `ההרשאות שזוהו: ${s.manifest.permissions.join(', ') || 'אין'}. ללא אישורן מערכת אנדרואיד תחסום גישה למשאב או תזרוק SecurityException.`,
        keyPoints: ['ציון שמות ההרשאות', 'הקשר ישיר לפיצ׳ר בקוד', 'הבחנה בין רגילה למסוכנת'],
      },
      {
        question: `במחלקה ${mainMeta.cls} (${short(mainActPath)}), כיצד הקוד מקשר את קובץ התצוגה (XML layout) וניגש לפקדים שבו?`,
        category: 'קישור ממשק לקוד',
        rubricRef: 'דרישת חובה 3',
        relatedFile: mainActPath,
        codeSymbolOrLine: `${mainMeta.cls} · setContentView / findViewById`,
        hint: 'חפש קריאה ל-setContentView או inflate.',
        modelAnswer: 'הקוד טוען את קובץ הפריסה ב-onCreate (באמצעות setContentView או ViewBinding) ומאתר פקדים לפי id כדי להצמיד להם נתונים ומאזינים.',
        keyPoints: ['שיטת טעינת הפריסה', 'זיהוי לפי ID או Binding', 'קישור למאזינים'],
      },
    ],
    level2: [
      {
        question: `תאר כיצד מתבצע מעבר בין מסך ${mainMeta.cls} למסך ${secondMeta.cls} בקובץ ${short(mainActPath)}, ואיזה מידע מועבר ביניהם.`,
        category: 'ניווט ו-Intent',
        rubricRef: 'שליטה בקוד · 25%',
        relatedFile: mainActPath,
        codeSymbolOrLine: `${mainMeta.cls} -> ${secondMeta.cls} (Intent)`,
        hint: 'חפש new Intent או startActivity והעברת putExtra/getExtra.',
        modelAnswer: 'מעבר מפורש (Explicit Intent) מפעיל את המסך הבא ומעביר מזהים או אובייקטים דרך putExtra/getExtra או Bundle.',
        keyPoints: ['Intent מפורש', 'שמות המפתחות והנתונים', 'שליפה במסך היעד'],
      },
      {
        question: `איזה מאזין (Listener) או אירוע מרכזי מופעל במחלקה ${mainMeta.cls}, ומה רצף הפעולות שקורה מרגע פעולת המשתמש?`,
        category: 'אירועי ממשק',
        rubricRef: 'דרישת חובה 4',
        relatedFile: mainActPath,
        codeSymbolOrLine: `${mainMeta.cls} · ${mainMeta.method}()`,
        hint: 'עקוב אחרי הקוד שבתוך lambda, onClick או onOptionsItemSelected.',
        modelAnswer: 'יש לפרט את הבדיקות על הקלט, שינוי המצב/קריאה לשכבת הנתונים ועדכון הממשק המוצג למשתמש.',
        keyPoints: ['זיהוי הפקד והמאזין', 'תיאור ולידציה ולוגיקה', 'עדכון התצוגה'],
      },
      {
        question: `כיצד המחלקות ${mainMeta.cls} ו-${s10Meta.cls} מטפלות במחזור החיים (Lifecycle) — למשל ב-onResume, onPause או onDestroy?`,
        category: 'מחזור חיים',
        rubricRef: 'שליטה בחומר התיאורטי · 15%',
        relatedFile: s10File,
        codeSymbolOrLine: `${s10Meta.cls} · onResume / onPause / onDestroy`,
        hint: 'חשוב על מאזינים, חיישנים, BroadcastReceiver או DB שצריך לשחרר כשהמסך עובר לרקע.',
        modelAnswer: 'שחרור מאזינים וחיישנים ב-onPause/onDestroy ורישומם מחדש ב-onResume מונעים דליפות זיכרון ובזבוז סוללה.',
        keyPoints: ['הבדל בין onCreate ל-onResume', 'שחרור משאבים', 'מניעת קריסה או דליפה'],
      },
      {
        question: `איפה בפרויקט מופיעות תיבות דו-שיח (Dialogs) או תפריטים (Menus), ומדוע השתמשת בהן במקום לפתוח מסך חדש?`,
        category: 'הנדסת אנוש ו-UI',
        rubricRef: 'מדד איכות 13',
        relatedFile: s.checks.dialogEvidence[0]?.file || mainActPath,
        codeSymbolOrLine: 'AlertDialog / Menu',
        hint: 'חשוב על אישור פעולה, בחירה מהירה או ניווט צף.',
        modelAnswer: 'דיאלוגים ותפריטים מאפשרים אינטראקציה ממוקדת ומהירה מבלי לאבד את ההקשר של המסך הנוכחי.',
        keyPoints: ['זיהוי המקום בקוד', 'נימוק UX ברור', 'תגובה לבחירת המשתמש'],
      },
      {
        question: `מה יקרה אם המשתמש ילחץ פעמיים במהירות על כפתור פעולה או יזין שדה ריק ב-${secondMeta.cls}? כיצד הקוד שלך מגן מפני כך?`,
        category: 'אימות קלט ובטיחות ממשק',
        rubricRef: 'דרישת חובה 1–2',
        relatedFile: secondActPath,
        codeSymbolOrLine: `${secondMeta.cls} · Validation`,
        hint: 'בדוק אם יש trim/isEmpty, בדיקת null או נטרול זמני של כפתור.',
        modelAnswer: 'בדיקת תקינות קלט לפני השמירה, הצגת שגיאה ברורה למשתמש ומניעת שליחה כפולה שומרים על עקביות הנתונים.',
        keyPoints: ['בדיקת קלט ריק/שגוי', 'הודעה למשתמש', 'מניעת כפילות'],
      },
    ],
    level3: [
      {
        question: `כיצד נשמרים וכיצד נשלפים הנתונים בפרויקט (${s.database.dbTypes.join(', ') || 'שכבת הנתונים'}) בתוך המחלקה ${dbMeta.cls} (${short(dbFile)})?`,
        category: 'בסיס נתונים (סעיף 7)',
        rubricRef: 'אחסון וטיפול בבסיס נתונים · 10%',
        relatedFile: dbFile,
        codeSymbolOrLine: `${dbMeta.cls} · ${dbMeta.method}()`,
        hint: 'פרט את מבנה הטבלה/אוסף, פעולת הכתיבה ופעולת הקריאה או ההאזנה בזמן אמת.',
        modelAnswer: 'יש לתאר את הסכמה (שדות ומפתח ראשי), הפונקציה שמבצעת Insert/Set והפונקציה או המאזין ששולפים ומעדכנים את הממשק.',
        keyPoints: ['סוג בסיס הנתונים ומבנהו', 'זרימת כתיבה מלאה', 'זרימת קריאה ועדכון מסך'],
      },
      {
        question: `מנה שני עקרונות OOP (הורשה, הכלה, כימוס או פולימורפיזם) שיישמת במחלקות הפרויקט (לדוגמה ב-${fName(0).split('/').pop()} או ${fName(1).split('/').pop()}) והסבר מדוע.`,
        category: 'תכנות מונחה עצמים (OOP)',
        rubricRef: 'מדד איכות 12',
        relatedFile: fName(1),
        codeSymbolOrLine: 'class / extends / private',
        hint: 'הצבע על מחלקת מודל, מחלקת בסיס משותפת או אובייקט שמכיל אובייקט אחר.',
        modelAnswer: 'יש להציג הפרדת תחומי אחריות בין מחלקות מודל, שכבת נתונים ושכבת תצוגה, וכימוס שדות באמצעות הרשאות גישה.',
        keyPoints: ['שמות מחלקות אמיתיים', 'עיקרון OOP מנומק', 'יתרון תחזוקה והפרדת שכבות'],
      },
      {
        question: `הסבר את המימוש והתפקיד של נושא הליבה שזוהה במחלקה ${s6Meta.cls} (${s.section6Detected[0]?.name || 'סעיף 6'}) וכיצד הוא משרת את הפרויקט.`,
        category: 'נושאי סעיף 6',
        rubricRef: 'שימוש בנושאי סעיף 6 · 10%',
        relatedFile: s6File,
        codeSymbolOrLine: `${s6Meta.cls} · ${s.section6Detected[0]?.name || 'Section 6'}`,
        hint: 'פרט מדוע אי אפשר להחליף אותו בפתרון פשוט יותר.',
        modelAnswer: 'יש לתאר את תפקיד הרכיב בקוד, המחלקות והממשקים שהוא מממש ואיך הוא משתלב בזרימת הנתונים הכללית של האפליקציה.',
        keyPoints: ['זיהוי המחלקה והממשק', 'שלבי העבודה בזמן ריצה', 'התאמה לדרישת המחוון'],
      },
      {
        question: `אילו מבני נתונים בחרת להשתמש בהם בפרויקט (למשל ArrayList, HashMap, List) ומדוע הם המתאימים ביותר לנתונים שלך?`,
        category: 'מבני נתונים',
        rubricRef: 'מדד איכות 15',
        relatedFile: s.checks.dataStructuresEvidence[0]?.file || dbFile,
        codeSymbolOrLine: 'ArrayList / Map / Set',
        hint: 'התייחס לסדר תצוגה, ייחודיות או מהירות חיפוש לפי מפתח.',
        modelAnswer: 'בחירת מבנה נתונים נובעת מסיבוכיות חיפוש/הוספה, שמירה על סדר תצוגה (List) או מיפוי מפתח-ערך (Map).',
        keyPoints: ['זיהוי מבנה הנתונים בקוד', 'נימוק יעילות ושימושיות', 'חלופה שלא נבחרה ולמה'],
      },
      {
        question: `מדוע במחוון של משרד החינוך SharedPreferences או קובץ טקסט אינם נחשבים בסיס נתונים, וכיצד ${dbMeta.cls} עונה על דרישה זו?`,
        category: 'מחוון ובסיסי נתונים',
        rubricRef: 'סעיף 7',
        relatedFile: dbFile,
        codeSymbolOrLine: `${dbMeta.cls} vs SharedPreferences`,
        hint: 'השווה בין זוגות מפתח-ערך פשוטים לשאילתות, סכמה, קשרים ועדכון סינכרוני.',
        modelAnswer: 'SharedPreferences מיועד להגדרות פשוטות בלבד ואינו תומך בשאילתות, יחסים, ריבוי ישויות או סנכרון ענן כמו SQLite/Room/Firebase.',
        keyPoints: ['מגבלות SharedPreferences', 'יתרונות בסיס הנתונים שנבחר', 'התייחסות לקריאה וכתיבה'],
      },
    ],
    level4: [
      {
        question: `מדוע אסור לבצע גישה לרשת או לבסיס נתונים כבד על גבי ה-Main Thread (UI Thread) באנדרואיד, ואיך טיפלת בכך ב-${dbMeta.cls} / ${s6Meta.cls}?`,
        category: 'אסינכרוניות ותיאוריה',
        rubricRef: 'שליטה בחומר התיאורטי · 15%',
        relatedFile: dbFile,
        codeSymbolOrLine: 'Thread / Callback / Worker',
        hint: 'חשוב על שגיאת ANR (Application Not Responding) והחסימה של ציור המסך.',
        modelAnswer: 'חסימת ה-UI Thread מקפיאה את הממשק וגורמת ל-ANR. פתרונות אסינכרוניים (Callbacks, Threads, WorkManager) מעבירים את העבודה לרקע ומעדכנים חזרה ב-Main Thread.',
        keyPoints: ['מושג ANR', 'המנגנון שמומש בפרויקט', 'עדכון בטוח של הממשק'],
      },
      {
        question: `נמק את הבחירה שלך בנושא המתקדם במחלקה ${s9Meta.cls} (${s.section9Detected[0]?.name || 'סעיף 9/10'}): איזה צורך פתר ומהם שני אתגרים או מגבלות בו?`,
        category: 'הרחבות מתקדמות',
        rubricRef: 'הרחבות · 20%',
        relatedFile: s9File,
        codeSymbolOrLine: `${s9Meta.cls} · ${s.section9Detected[0]?.name || 'Extension'}`,
        hint: 'התייחס להרשאות, סוללה, דיוק, זמינות רשת או מצבי שגיאה.',
        modelAnswer: 'הצגת הבנה מעמיקה של הארכיטקטורה, מגבלות חומרה/רשת וטיפול במקרי קצה מראה שליטה אמיתית בחומר התיאורטי.',
        keyPoints: ['מטרת ההרחבה בפרויקט', 'שתי מגבלות/אתגרים', 'פתרון שיושם בקוד'],
      },
      {
        question: `מה יקרה אם למשתמש יתנתק האינטרנט בדיוק בזמן שמירה או שליפת נתונים במחלקה ${dbMeta.cls}? כיצד האפליקציה מגיבה או צריכה להגיב?`,
        category: 'מצבי קצה ואמינות',
        rubricRef: 'שליטה בחומר התיאורטי · 15%',
        relatedFile: dbFile,
        codeSymbolOrLine: `${dbMeta.cls} · onFailure / Offline`,
        hint: 'בדוק האם קיים catch, onFailureListener או מטמון מקומי (Room/Cache).',
        modelAnswer: 'נדרש טיפול מסודר בשגיאות (onFailure/try-catch), הודעה ברורה למשתמש ושמירת עותק מקומי/תור ניסיון חוזר (Offline First).',
        keyPoints: ['תפיסת שגיאות רשת', 'שמירת עקביות מידע', 'משוב ברור למשתמש'],
      },
      {
        question: `מהי המשמעות של הפרדת לוגיקה מתצוגה (MVC / MVVM / Repository) בפרויקט שלך (${dbMeta.cls} מול ${mainMeta.cls}), ומה היתרון שלה?`,
        category: 'ארכיטקטורת תוכנה',
        rubricRef: 'מדד איכות 12',
        relatedFile: dbFile,
        codeSymbolOrLine: `${dbMeta.cls} · Separation of Concerns`,
        hint: 'חשוב על הקטנת התלות בין Activity לבין לוגיקת ה-DB והרשת.',
        modelAnswer: 'הפרדת שכבות מאפשרת לערוך UI ללא פגיעה בלוגיקה העסקית, מקלה על בדיקות יחידה ומונעת שכפול קוד.',
        keyPoints: ['הגדרת תפקיד כל שכבה', 'מיפוי לקבצי הפרויקט', 'יתרון תחזוקה ובדיקה'],
      },
      {
        question: `אילו אמצעי אבטחה ופרטיות חשוב ליישם בפרויקט "${s.projectName}" (ניהול מפתחות, הרשאות מינימליות וכללי גישה ל-DB)?`,
        category: 'אבטחת מידע והנדסת תוכנה',
        rubricRef: 'שליטה בחומר התיאורטי · 15%',
        relatedFile: manifestPath,
        codeSymbolOrLine: 'Permissions / Security Rules',
        hint: 'התייחס ל-least privilege ולשמירה על מפתחות API מחוץ לקוד הגלוי.',
        modelAnswer: 'אין לשמור מפתחות רגישים או סיסמאות בקוד, יש לאכוף הרשאות מינימליות ולחייב כללי גישה קפדניים בצד שרת/DB.',
        keyPoints: ['מפתחות וסודות', 'כללי גישה לנתונים', 'עיקרון ההרשאה המינימלית'],
      },
    ],
    level5: [
      {
        question: `אם הבוחן מבקש ממך למחוק את קריאת העדכון או המאזין מתוך ${dbMeta.cls} (${short(dbFile)}), מה בדיוק יקרה על המסך ובבסיס הנתונים?`,
        category: 'דיבוג והבנה לעומק',
        rubricRef: 'שליטה בקוד · 25%',
        relatedFile: dbFile,
        codeSymbolOrLine: `${dbMeta.cls} · ${dbMeta.method}()`,
        hint: 'הפרד בין מה שיקרה בזיכרון המקומי לבין מה שיישמר ב-DB לאחר סגירה ופתיחה מחדש.',
        modelAnswer: 'תשובה מלאה מפרידה בין השכבה המקומית (תצוגה/זיכרון), שכבת השמירה הקבועה וסנכרון מחדש לאחר Restart.',
        keyPoints: ['השפעה מיידית על UI', 'השפעה על הנתונים השמורים', 'זיהוי השורה המדויקת'],
      },
      {
        question: `אילו שינויים מינימליים בקוד נדרשים כדי להוסיף סינון או מיון דינמי חדש על הרשימה שמוצגת ב-${mainMeta.cls}?`,
        category: 'שינוי חי בזמן בגרות',
        rubricRef: 'שליטה בקוד · 25%',
        relatedFile: s6File,
        codeSymbolOrLine: `${s6Meta.cls} · Filter / Sort`,
        hint: 'פרט את המסלול מהפקד במסך, דרך הלוגיקה או שאילתת ה-DAO/Firestore, ועד לעדכון המתאם.',
        modelAnswer: 'יש לעדכן פקד בחירה ב-UI, להוסיף לוגיקת סינון/מיון בשאילתה או ב-Repository ולעדכן את התצוגה (notify/submitList).',
        keyPoints: ['שינוי ממשק', 'שינוי שאילתה או אלגוריתם', 'עדכון התצוגה'],
      },
      {
        question: `מצא תרחיש אחד שבו הקוד במחלקה ${secondMeta.cls} (${short(secondActPath)}) עלול לגרום ל-NullPointerException או קריסה בזמן ריצה, והסבר כיצד לתקנו.`,
        category: 'איתור באגים וסיכוני קריסה',
        rubricRef: 'דרישת חובה 1',
        relatedFile: secondActPath,
        codeSymbolOrLine: `${secondMeta.cls} · Null-safety / Extras`,
        hint: 'חפש המרות טיפוס, שדות שמגיעים מ-Intent או אובייקט שלא אותחל לפני קריאה.',
        modelAnswer: 'הגנת null, בדיקת תקינות Intent extras, ולידציה של המרות מספרים (NumberFormatException) וטיפול באתחול לפני שימוש מונעים קריסות.',
        keyPoints: ['זיהוי נקודת תורפה אמיתית', 'הסבר למה היא קורסת', 'תיקון קונקרטי בקוד'],
      },
      {
        question: `בחר מחלקה מורכבת שכתבת (למשל ${s9Meta.cls} ב-${short(s9File)}) והסבר שלב אחר שלב מה היית משנה בה לו היו מצטרפים פי 100 יותר נתונים או משתמשים.`,
        category: 'סקיילביליות וביצועים',
        rubricRef: 'שליטה בחומר התיאורטי · 15%',
        relatedFile: s9File,
        codeSymbolOrLine: `${s9Meta.cls} · Pagination / Indexing`,
        hint: 'חשוב על pagination, אינדקסים ב-DB, DiffUtil ב-RecyclerView ומטמון.',
        modelAnswer: 'מעבר לטעינה מדורגת (Paging), הוספת אינדקסים, צמצום עדכוני UI מיותרים ועבודה ב-DiffUtil משפרים דרמטית ביצועים וצריכת זיכרון.',
        keyPoints: ['זיהוי צוואר בקבוק', 'פתרון בשכבת ה-DB/רשת', 'פתרון בשכבת ה-UI'],
      },
      {
        question: `נניח שהשתמשת בתיעוד או בכלי AI כדי לכתוב חלק מהמחלקה ${s9Meta.cls} (${short(s9File)}). הסבר כל שורת החלטה עיקרית בו והראה איך התאמת אותו לפרויקט.`,
        category: 'אימות הבנת קוד חיצוני/AI',
        rubricRef: 'מחוון חלק ב׳ · שליטה בקוד 25%',
        relatedFile: s9File,
        codeSymbolOrLine: `${s9Meta.cls} · Code Ownership`,
        hint: 'הדגש אילו משתנים, תנאים, קבועים או מבנה נתונים הותאמו לדרישת המערכת שלך.',
        modelAnswer: 'התלמיד חייב לשלוט בקלט, בפלט, במקרי הקצה ובסיבת כל קריאת API בתוך הקוד ולהסביר במפורש מה שינה לטובת הפרויקט.',
        keyPoints: ['הבנת המימוש לעומק', 'הסבר על התאמות שבוצעו', 'ציון ושקיפות בתיעוד'],
      },
    ],
  };

  return QUIZ_LEVELS.flatMap((lvl, lvlIdx) =>
    byLevel[lvl.key].map((q, qIdx) => ({
      id: `q-${lvl.level}-${qIdx + 1}`,
      number: lvlIdx * 5 + qIdx + 1,
      level: lvl.level,
      levelTitle: lvl.shortLabel,
      ...q,
    }))
  );
}
