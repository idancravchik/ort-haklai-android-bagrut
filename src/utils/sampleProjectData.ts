import JSZip from 'jszip';

const SAMPLE_FILES: Record<string, string> = {
  'SmartGreenhouse/app/src/main/AndroidManifest.xml': `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="il.ort.haklai.smartgreenhouse">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />

    <application
        android:allowBackup="true"
        android:label="חממה חכמה - אורט חקלאי"
        android:supportsRtl="true"
        android:theme="@style/Theme.Material3.Light.NoActionBar">

        <meta-data
            android:name="com.google.android.geo.API_KEY"
            android:value="\${MAPS_API_KEY}" />

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <activity android:name=".PlotDetailActivity" android:exported="false" />
        <activity android:name=".SensorMonitorActivity" android:exported="false" />

        <service
            android:name=".ClimateAlertService"
            android:enabled="true"
            android:exported="false" />

        <receiver
            android:name=".ConnectivityReceiver"
            android:exported="false" />
    </application>
</manifest>
`,
  'SmartGreenhouse/app/build.gradle.kts': `plugins {
    id("com.android.application")
    id("com.google.gms.google-services")
}

android {
    namespace = "il.ort.haklai.smartgreenhouse"
    compileSdk = 35

    defaultConfig {
        applicationId = "il.ort.haklai.smartgreenhouse"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.room:room-runtime:2.6.1")
    annotationProcessor("androidx.room:room-compiler:2.6.1")
    implementation("androidx.work:work-runtime:2.9.1")
    implementation("com.google.firebase:firebase-firestore:25.1.1")
    implementation("com.google.android.gms:play-services-maps:19.0.0")
    implementation("com.google.android.gms:play-services-location:21.3.0")
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/model/AgriZone.java': `package il.ort.haklai.smartgreenhouse.model;

/**
 * מחלקת בסיס לאזור חקלאי בחוות בית הספר אורט חקלאי.
 * משמשת להדגמת עיקרון ההורשה ב-OOP.
 */
public abstract class AgriZone {
    protected String zoneId;
    protected String displayName;
    protected double areaSqm;

    public AgriZone(String zoneId, String displayName, double areaSqm) {
        this.zoneId = zoneId;
        this.displayName = displayName;
        this.areaSqm = areaSqm;
    }

    public String getZoneId() {
        return zoneId;
    }

    public String getDisplayName() {
        return displayName;
    }

    public double getAreaSqm() {
        return areaSqm;
    }

    public abstract double calculateDailyWaterLiters(double humidityPercent, double tempCelsius);
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/model/GreenhousePlot.java': `package il.ort.haklai.smartgreenhouse.model;

import androidx.annotation.NonNull;
import androidx.room.Entity;
import androidx.room.PrimaryKey;

/**
 * ישות חלקת חממה השמורה גם מקומית ב-Room וגם מסונכרנת מול Firestore.
 */
@Entity(tableName = "greenhouse_plots")
public class GreenhousePlot extends AgriZone {
    @PrimaryKey
    @NonNull
    public String id;
    public String cropType;
    public double moisturePercent;
    public double temperatureCelsius;
    public double latitude;
    public double longitude;
    public long lastIrrigationTimestamp;

    public GreenhousePlot(
            @NonNull String id,
            String displayName,
            double areaSqm,
            String cropType,
            double moisturePercent,
            double temperatureCelsius,
            double latitude,
            double longitude,
            long lastIrrigationTimestamp) {
        super(id, displayName, areaSqm);
        this.id = id;
        this.cropType = cropType;
        this.moisturePercent = moisturePercent;
        this.temperatureCelsius = temperatureCelsius;
        this.latitude = latitude;
        this.longitude = longitude;
        this.lastIrrigationTimestamp = lastIrrigationTimestamp;
    }

    /**
     * חישוב אלגוריתמי לכמות המים היומית הנדרשת לחלקה לפי טמפרטורה, לחות ושטח.
     */
    @Override
    public double calculateDailyWaterLiters(double humidityPercent, double tempCelsius) {
        double drynessFactor = Math.max(0.2, (80.0 - humidityPercent) / 50.0);
        double heatFactor = tempCelsius > 28.0 ? 1.35 : tempCelsius < 18.0 ? 0.75 : 1.0;
        double cropMultiplier = "עגבניות שרי".equals(cropType) ? 1.2 : "תותים".equals(cropType) ? 1.4 : 1.0;
        return Math.round(areaSqm * 1.8 * drynessFactor * heatFactor * cropMultiplier * 10.0) / 10.0;
    }

    public boolean needsUrgentIrrigation() {
        return moisturePercent < 32.0 || temperatureCelsius > 34.0;
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/data/PlotDao.java': `package il.ort.haklai.smartgreenhouse.data;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;
import il.ort.haklai.smartgreenhouse.model.GreenhousePlot;
import java.util.List;

/**
 * ממשק DAO לשאילתות מתקדמות על חלקות החממה במסד הנתונים המקומי.
 */
@Dao
public interface PlotDao {
    @Query("SELECT * FROM greenhouse_plots ORDER BY moisturePercent ASC")
    List<GreenhousePlot> getAllOrderedByMoisture();

    @Query("SELECT * FROM greenhouse_plots WHERE cropType = :crop GROUP BY id")
    List<GreenhousePlot> getByCropGrouped(String crop);

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertAll(List<GreenhousePlot> plots);

    @Query("UPDATE greenhouse_plots SET moisturePercent = :moisture, lastIrrigationTimestamp = :timestamp WHERE id = :plotId")
    void updateIrrigation(String plotId, double moisture, long timestamp);
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/data/GreenhouseRepository.java': `package il.ort.haklai.smartgreenhouse.data;

import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FirebaseFirestore;
import com.google.firebase.firestore.ListenerRegistration;
import il.ort.haklai.smartgreenhouse.model.GreenhousePlot;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * שכבת Repository המפרידה בין הממשק לבין Firestore ו-Room.
 * תומכת בכתיבה, קריאה ועדכון סינכרוני בזמן אמת (מזכה ב-2 נושאים מסעיף 10).
 */
public class GreenhouseRepository {
    private static final String COLLECTION_PLOTS = "greenhouse_plots";
    private final FirebaseFirestore firestore = FirebaseFirestore.getInstance();
    private final PlotDao localDao;
    private ListenerRegistration registration;

    public interface PlotsListener {
        void onPlotsUpdated(List<GreenhousePlot> plots);
        void onError(String message);
    }

    public GreenhouseRepository(PlotDao localDao) {
        this.localDao = localDao;
    }

    public void listenPlotsRealtime(PlotsListener listener) {
        registration = firestore.collection(COLLECTION_PLOTS)
                .addSnapshotListener((snapshots, error) -> {
                    if (error != null || snapshots == null) {
                        listener.onError("שגיאה בקריאת נתוני החממה מהענן");
                        return;
                    }
                    List<GreenhousePlot> result = new ArrayList<>();
                    for (DocumentSnapshot doc : snapshots.getDocuments()) {
                        String id = doc.getId();
                        String name = doc.getString("displayName");
                        String crop = doc.getString("cropType");
                        Double area = doc.getDouble("areaSqm");
                        Double moisture = doc.getDouble("moisturePercent");
                        Double temp = doc.getDouble("temperatureCelsius");
                        Double lat = doc.getDouble("latitude");
                        Double lng = doc.getDouble("longitude");
                        Long ts = doc.getLong("lastIrrigationTimestamp");
                        result.add(new GreenhousePlot(
                                id,
                                name != null ? name : "חלקה ללא שם",
                                area != null ? area : 40.0,
                                crop != null ? crop : "ירקות",
                                moisture != null ? moisture : 45.0,
                                temp != null ? temp : 24.0,
                                lat != null ? lat : 32.15,
                                lng != null ? lng : 34.89,
                                ts != null ? ts : System.currentTimeMillis()
                        ));
                    }
                    new Thread(() -> localDao.insertAll(result)).start();
                    listener.onPlotsUpdated(result);
                });
    }

    public void triggerIrrigation(String plotId, double newMoisture, Runnable onSuccess) {
        long now = System.currentTimeMillis();
        Map<String, Object> updates = new HashMap<>();
        updates.put("moisturePercent", newMoisture);
        updates.put("lastIrrigationTimestamp", now);

        firestore.collection(COLLECTION_PLOTS)
                .document(plotId)
                .update(updates)
                .addOnSuccessListener(unused -> {
                    new Thread(() -> localDao.updateIrrigation(plotId, newMoisture, now)).start();
                    onSuccess.run();
                });
    }

    public void saveNewPlot(GreenhousePlot plot) {
        Map<String, Object> data = new HashMap<>();
        data.put("displayName", plot.getDisplayName());
        data.put("areaSqm", plot.getAreaSqm());
        data.put("cropType", plot.cropType);
        data.put("moisturePercent", plot.moisturePercent);
        data.put("temperatureCelsius", plot.temperatureCelsius);
        data.put("latitude", plot.latitude);
        data.put("longitude", plot.longitude);
        data.put("lastIrrigationTimestamp", plot.lastIrrigationTimestamp);
        firestore.collection(COLLECTION_PLOTS).document(plot.id).set(data);
    }

    public void detach() {
        if (registration != null) {
            registration.remove();
            registration = null;
        }
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/worker/IrrigationWorker.java': `package il.ort.haklai.smartgreenhouse.worker;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

/**
 * משימת רקע מתוזמנת באמצעות WorkManager לבדיקת רמות לחות והפעלת השקיה חכמה.
 */
public class IrrigationWorker extends Worker {
    public IrrigationWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        double currentMoisture = getInputData().getDouble("moisture", 50.0);
        if (currentMoisture < 30.0) {
            // שלח פקודת השקיה מתוזמנת ושמור לוג
            return Result.success();
        }
        return Result.success();
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/service/ClimateAlertService.java': `package il.ort.haklai.smartgreenhouse.service;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import il.ort.haklai.smartgreenhouse.MainActivity;

/**
 * שירות רקע משמעותי המנטר חריגות טמפרטורה ושולח התראה למגדלים בחממה.
 */
public class ClimateAlertService extends Service {
    private static final String CHANNEL_ID = "greenhouse_climate_alerts";

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        double temperature = intent != null ? intent.getDoubleExtra("temp", 25.0) : 25.0;
        if (temperature > 34.0) {
            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                    .setContentTitle("התראת חום בחממה!")
                    .setContentText("הטמפרטורה הגיעה ל-" + temperature + "°C — בדוק אוורור והשקיה")
                    .setPriority(NotificationCompat.PRIORITY_HIGH);
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            nm.notify(101, builder.build());
        }
        scheduleNextCheck();
        return START_STICKY;
    }

    private void scheduleNextCheck() {
        AlarmManager alarmManager = (AlarmManager) getSystemService(ALARM_SERVICE);
        Intent retry = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, retry, PendingIntent.FLAG_IMMUTABLE);
        if (alarmManager != null) {
            alarmManager.set(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1800_000L, pi);
        }
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "התראות אקלים", NotificationManager.IMPORTANCE_HIGH);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/ConnectivityReceiver.java': `package il.ort.haklai.smartgreenhouse;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.widget.Toast;

/**
 * מאזין לאירועי מערכת — זיהוי ניתוק או חיבור מחדש לרשת האינטרנט.
 */
public class ConnectivityReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (ConnectivityManager.CONNECTIVITY_ACTION.equals(intent.getAction())) {
            Toast.makeText(context, "מצב תקשורת הרשת עודכן בחממה", Toast.LENGTH_SHORT).show();
        }
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/ui/PlotAdapter.java': `package il.ort.haklai.smartgreenhouse.ui;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;
import il.ort.haklai.smartgreenhouse.model.GreenhousePlot;
import java.util.ArrayList;
import java.util.List;

/**
 * מתאם RecyclerView להצגת חלקות החממה ומדדי הלחות שלהן.
 */
public class PlotAdapter extends RecyclerView.Adapter<PlotAdapter.PlotViewHolder> {
    public interface OnPlotClickListener {
        void onPlotClicked(GreenhousePlot plot);
    }

    private final List<GreenhousePlot> items = new ArrayList<>();
    private final OnPlotClickListener listener;

    public PlotAdapter(OnPlotClickListener listener) {
        this.listener = listener;
    }

    public void submitList(List<GreenhousePlot> next) {
        items.clear();
        items.addAll(next);
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public PlotViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext())
                .inflate(android.R.layout.simple_list_item_2, parent, false);
        return new PlotViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull PlotViewHolder holder, int position) {
        GreenhousePlot plot = items.get(position);
        holder.title.setText(plot.getDisplayName() + " (" + plot.cropType + ")");
        holder.subtitle.setText("לחות: " + plot.moisturePercent + "% | טמפ׳: " + plot.temperatureCelsius + "°C");
        holder.itemView.setOnClickListener(v -> listener.onPlotClicked(plot));
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class PlotViewHolder extends RecyclerView.ViewHolder {
        final TextView title;
        final TextView subtitle;

        PlotViewHolder(@NonNull View itemView) {
            super(itemView);
            title = itemView.findViewById(android.R.id.text1);
            subtitle = itemView.findViewById(android.R.id.text2);
        }
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/MainActivity.java': `package il.ort.haklai.smartgreenhouse;

import android.Manifest;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.ConnectivityManager;
import android.os.Bundle;
import android.view.Menu;
import android.view.MenuItem;
import android.widget.Toast;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.recyclerview.widget.LinearLayoutManager;
import androidx.recyclerview.widget.RecyclerView;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import il.ort.haklai.smartgreenhouse.data.GreenhouseRepository;
import il.ort.haklai.smartgreenhouse.model.GreenhousePlot;
import il.ort.haklai.smartgreenhouse.ui.PlotAdapter;
import il.ort.haklai.smartgreenhouse.worker.IrrigationWorker;
import java.util.concurrent.TimeUnit;

/**
 * מסך ראשי — מציג את רשימת החלקות בחממה של אורט חקלאי,
 * כולל תפריט עליון, דיאלוג הוספת חלקה והרשאות זמן-ריצה.
 */
public class MainActivity extends AppCompatActivity {
    private PlotAdapter adapter;
    private GreenhouseRepository repository;
    private final ConnectivityReceiver receiver = new ConnectivityReceiver();

    private final ActivityResultLauncher<String> permissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestPermission(), granted -> {
                if (!granted) {
                    Toast.makeText(this, "הרשאת מיקום נדרשת להצגת החלקות על המפה", Toast.LENGTH_LONG).show();
                }
            });

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        RecyclerView rvPlots = findViewById(R.id.rvPlots);
        rvPlots.setLayoutManager(new LinearLayoutManager(this));
        adapter = new PlotAdapter(this::openPlotDetails);
        rvPlots.setAdapter(adapter);

        permissionLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION);
        scheduleBackgroundIrrigationCheck();
    }

    private void openPlotDetails(GreenhousePlot plot) {
        Intent intent = new Intent(this, PlotDetailActivity.class);
        intent.putExtra("plotId", plot.id);
        intent.putExtra("plotName", plot.getDisplayName());
        intent.putExtra("moisture", plot.moisturePercent);
        intent.putExtra("lat", plot.latitude);
        intent.putExtra("lng", plot.longitude);
        startActivity(intent);
    }

    private void scheduleBackgroundIrrigationCheck() {
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
                IrrigationWorker.class, 6, TimeUnit.HOURS
        ).build();
        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
                "irrigation_check",
                ExistingPeriodicWorkPolicy.KEEP,
                request
        );
    }

    @Override
    public boolean onCreateOptionsMenu(Menu menu) {
        getMenuInflater().inflate(R.menu.main_menu, menu);
        return true;
    }

    @Override
    public boolean onOptionsItemSelected(@NonNull MenuItem item) {
        if (item.getItemId() == R.id.action_sensors) {
            startActivity(new Intent(this, SensorMonitorActivity.class));
            return true;
        }
        if (item.getItemId() == R.id.action_add_plot) {
            showAddPlotDialog();
            return true;
        }
        return super.onOptionsItemSelected(item);
    }

    private void showAddPlotDialog() {
        new AlertDialog.Builder(this)
                .setTitle("הוספת חלקה חדשה")
                .setMessage("להוסיף חלקת עגבניות שרי לניטור בחממה דרומית?")
                .setPositiveButton("הוסף", (dialog, which) -> {
                    GreenhousePlot plot = new GreenhousePlot(
                            "plot_" + System.currentTimeMillis(),
                            "חממה דרומית ב׳",
                            65.0,
                            "עגבניות שרי",
                            42.0,
                            27.5,
                            32.152,
                            34.892,
                            System.currentTimeMillis()
                    );
                    if (repository != null) repository.saveNewPlot(plot);
                })
                .setNegativeButton("ביטול", null)
                .show();
    }

    @Override
    protected void onResume() {
        super.onResume();
        registerReceiver(receiver, new IntentFilter(ConnectivityManager.CONNECTIVITY_ACTION));
    }

    @Override
    protected void onPause() {
        super.onPause();
        unregisterReceiver(receiver);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (repository != null) repository.detach();
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/PlotDetailActivity.java': `package il.ort.haklai.smartgreenhouse;

import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import com.google.android.gms.maps.CameraUpdateFactory;
import com.google.android.gms.maps.GoogleMap;
import com.google.android.gms.maps.OnMapReadyCallback;
import com.google.android.gms.maps.SupportMapFragment;
import com.google.android.gms.maps.model.LatLng;
import com.google.android.gms.maps.model.MarkerOptions;

/**
 * מסך פרטי חלקה עם מפת Google Maps ופעולת השקיה ידנית.
 */
public class PlotDetailActivity extends AppCompatActivity implements OnMapReadyCallback {
    private String plotName;
    private double lat;
    private double lng;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_plot_detail);

        plotName = getIntent().getStringExtra("plotName");
        double moisture = getIntent().getDoubleExtra("moisture", 50.0);
        lat = getIntent().getDoubleExtra("lat", 32.15);
        lng = getIntent().getDoubleExtra("lng", 34.89);

        TextView tvTitle = findViewById(R.id.tvPlotTitle);
        TextView tvMoisture = findViewById(R.id.tvMoisture);
        Button btnIrrigate = findViewById(R.id.btnIrrigate);

        tvTitle.setText(plotName != null ? plotName : "פרטי חלקה");
        tvMoisture.setText("לחות קרקע נוכחית: " + moisture + "%");

        btnIrrigate.setOnClickListener(v -> tvMoisture.setText("השקיה הופעלה — יעד לחות: 72%"));

        SupportMapFragment mapFragment = (SupportMapFragment)
                getSupportFragmentManager().findFragmentById(R.id.plotMap);
        if (mapFragment != null) {
            mapFragment.getMapAsync(this);
        }
    }

    @Override
    public void onMapReady(@NonNull GoogleMap googleMap) {
        LatLng location = new LatLng(lat, lng);
        googleMap.addMarker(new MarkerOptions().position(location).title(plotName));
        googleMap.moveCamera(CameraUpdateFactory.newLatLngZoom(location, 17f));
    }
}
`,
  'SmartGreenhouse/app/src/main/java/il/ort/haklai/smartgreenhouse/SensorMonitorActivity.java': `package il.ort.haklai.smartgreenhouse;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Bundle;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;

/**
 * מסך ניטור חיישני אור/טמפרטורה באמצעות SensorManager.
 */
public class SensorMonitorActivity extends AppCompatActivity implements SensorEventListener {
    private SensorManager sensorManager;
    private Sensor lightSensor;
    private TextView tvLux;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_sensor_monitor);
        tvLux = findViewById(R.id.tvLuxValue);
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            lightSensor = sensorManager.getDefaultSensor(Sensor.TYPE_LIGHT);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (lightSensor != null) {
            sensorManager.registerListener(this, lightSensor, SensorManager.SENSOR_DELAY_NORMAL);
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        float lux = event.values[0];
        tvLux.setText("עוצמת הארה בחממה: " + Math.round(lux) + " lux");
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}
}
`,
  'SmartGreenhouse/app/src/main/res/layout/activity_main.xml': `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="16dp">

    <TextView
        android:id="@+id/tvHeader"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="חממה חכמה — אורט חקלאי"
        android:textSize="22sp"
        android:textStyle="bold" />

    <androidx.recyclerview.widget.RecyclerView
        android:id="@+id/rvPlots"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:layout_marginTop="12dp" />
</LinearLayout>
`,
  'SmartGreenhouse/app/src/main/res/layout/activity_plot_detail.xml': `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:padding="16dp">

    <TextView
        android:id="@+id/tvPlotTitle"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:textSize="20sp"
        android:textStyle="bold" />

    <TextView
        android:id="@+id/tvMoisture"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:layout_marginTop="8dp" />

    <Button
        android:id="@+id/btnIrrigate"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:layout_marginTop="12dp"
        android:text="הפעל השקיה" />

    <fragment
        android:id="@+id/plotMap"
        android:name="com.google.android.gms.maps.SupportMapFragment"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:layout_marginTop="16dp" />
</LinearLayout>
`,
  'SmartGreenhouse/app/src/main/res/layout/activity_sensor_monitor.xml': `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:gravity="center"
    android:orientation="vertical"
    android:padding="24dp">

    <TextView
        android:id="@+id/tvLuxValue"
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:text="ממתין לנתוני חיישן..."
        android:textSize="18sp" />
</LinearLayout>
`,
  'SmartGreenhouse/app/src/main/res/menu/main_menu.xml': `<?xml version="1.0" encoding="utf-8"?>
<menu xmlns:android="http://schemas.android.com/apk/res/android">
    <item
        android:id="@+id/action_add_plot"
        android:title="הוספת חלקה" />
    <item
        android:id="@+id/action_sensors"
        android:title="ניטור חיישנים" />
</menu>
`,
};

/**
 * Generates a real in-memory ZIP File for the ORT Agricultural School sample project
 * so it flows through the exact same JSZip extraction pipeline as student uploads.
 */
export async function buildSampleAndroidZipFile(): Promise<File> {
  const zip = new JSZip();
  for (const [path, content] of Object.entries(SAMPLE_FILES)) {
    zip.file(path, content);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  return new File([blob], 'SmartGreenhouse-ORT-Haklai.zip', { type: 'application/zip' });
}
