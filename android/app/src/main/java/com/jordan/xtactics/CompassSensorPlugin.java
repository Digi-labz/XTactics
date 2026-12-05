package com.jordan.xtactics;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.SystemClock;
import android.view.Display;
import android.view.Surface;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native hardware compass plugin for XTactics.
 * Uses TYPE_ROTATION_VECTOR (magnetometer + gyro + accelerometer sensor fusion) with
 * fallback to accelerometer + magnetometer, full tilt & screen-rotation compensation,
 * and True North magnetic declination via GeomagneticField.
 */
@CapacitorPlugin(name = "CompassSensor")
public class CompassSensorPlugin extends Plugin implements SensorEventListener {

    private SensorManager sensorManager;
    private Sensor rotSensor;
    private Sensor accelSensor;
    private Sensor magSensor;
    private boolean running = false;
    private int lastAccuracy = SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM;
    private long lastEmitMs = 0L;

    private final float[] rotMatrix = new float[9];
    private final float[] remapMatrix = new float[9];
    private final float[] orient = new float[3];
    private final float[] accelVals = new float[3];
    private final float[] magVals = new float[3];
    private boolean hasAccel = false;
    private boolean hasMag = false;

    private float declinationDeg = 0f;
    private boolean hasDeclination = false;

    @PluginMethod
    public void start(PluginCall call) {
        updateDeclinationFromCall(call);
        if (running) {
            call.resolve(new JSObject().put("running", true).put("hasDeclination", hasDeclination));
            return;
        }
        Context ctx = getContext();
        sensorManager = (SensorManager) ctx.getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager == null) {
            call.reject("SensorManager not available");
            return;
        }
        rotSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rotSensor != null) {
            sensorManager.registerListener(this, rotSensor, SensorManager.SENSOR_DELAY_UI);
            running = true;
        } else {
            accelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
            magSensor = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
            if (accelSensor != null && magSensor != null) {
                hasAccel = false;
                hasMag = false;
                sensorManager.registerListener(this, accelSensor, SensorManager.SENSOR_DELAY_UI);
                sensorManager.registerListener(this, magSensor, SensorManager.SENSOR_DELAY_UI);
                running = true;
            } else {
                call.reject("No compass sensor on this device");
                return;
            }
        }
        call.resolve(new JSObject().put("running", true).put("hasDeclination", hasDeclination));
    }

    @PluginMethod
    public void setLocation(PluginCall call) {
        updateDeclinationFromCall(call);
        call.resolve(new JSObject().put("declination", declinationDeg));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        stopSensors();
        call.resolve();
    }

    private void updateDeclinationFromCall(PluginCall call) {
        Double lat = call.getDouble("lat");
        Double lng = call.getDouble("lng");
        Double alt = call.getDouble("alt");
        if (lat != null && lng != null) {
            try {
                GeomagneticField gmf = new GeomagneticField(
                    lat.floatValue(),
                    lng.floatValue(),
                    alt != null ? alt.floatValue() : 0f,
                    System.currentTimeMillis()
                );
                declinationDeg = gmf.getDeclination();
                hasDeclination = true;
            } catch (Exception ignore) {}
        }
    }

    private void stopSensors() {
        if (sensorManager != null) {
            try { sensorManager.unregisterListener(this); } catch (Exception ignore) {}
        }
        running = false;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (running && sensorManager != null) {
            try { sensorManager.unregisterListener(this); } catch (Exception ignore) {}
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (running && sensorManager != null) {
            if (rotSensor != null) {
                sensorManager.registerListener(this, rotSensor, SensorManager.SENSOR_DELAY_UI);
            } else if (accelSensor != null && magSensor != null) {
                sensorManager.registerListener(this, accelSensor, SensorManager.SENSOR_DELAY_UI);
                sensorManager.registerListener(this, magSensor, SensorManager.SENSOR_DELAY_UI);
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        stopSensors();
        super.handleOnDestroy();
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {
        if (sensor != null && (sensor.getType() == Sensor.TYPE_MAGNETIC_FIELD || sensor.getType() == Sensor.TYPE_ROTATION_VECTOR)) {
            lastAccuracy = accuracy;
        }
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (!running || event == null || event.sensor == null) return;
        boolean gotMatrix = false;
        int type = event.sensor.getType();
        if (type == Sensor.TYPE_ROTATION_VECTOR) {
            SensorManager.getRotationMatrixFromVector(rotMatrix, event.values);
            gotMatrix = true;
        } else if (type == Sensor.TYPE_ACCELEROMETER) {
            System.arraycopy(event.values, 0, accelVals, 0, 3);
            hasAccel = true;
            if (hasMag) gotMatrix = SensorManager.getRotationMatrix(rotMatrix, null, accelVals, magVals);
        } else if (type == Sensor.TYPE_MAGNETIC_FIELD) {
            System.arraycopy(event.values, 0, magVals, 0, 3);
            hasMag = true;
            if (hasAccel) gotMatrix = SensorManager.getRotationMatrix(rotMatrix, null, accelVals, magVals);
        }
        if (!gotMatrix) return;

        long now = SystemClock.elapsedRealtime();
        if (now - lastEmitMs < 40L) return; // ~25 Hz smooth updates
        lastEmitMs = now;

        // Check if phone is held upright (>45 deg tilt) vs flat, and account for screen rotation
        SensorManager.getOrientation(rotMatrix, orient);
        float pitchDeg = (float) Math.toDegrees(orient[1]);
        boolean upright = Math.abs(pitchDeg) > 45f;

        int screenRot = Surface.ROTATION_0;
        try {
            WindowManager wm = (WindowManager) getContext().getSystemService(Context.WINDOW_SERVICE);
            if (wm != null) {
                Display d = wm.getDefaultDisplay();
                if (d != null) screenRot = d.getRotation();
            }
        } catch (Exception ignore) {}

        int axisX = SensorManager.AXIS_X;
        int axisY = upright ? SensorManager.AXIS_Z : SensorManager.AXIS_Y;
        if (!upright) {
            if (screenRot == Surface.ROTATION_90) { axisX = SensorManager.AXIS_Y; axisY = SensorManager.AXIS_MINUS_X; }
            else if (screenRot == Surface.ROTATION_180) { axisX = SensorManager.AXIS_MINUS_X; axisY = SensorManager.AXIS_MINUS_Y; }
            else if (screenRot == Surface.ROTATION_270) { axisX = SensorManager.AXIS_MINUS_Y; axisY = SensorManager.AXIS_X; }
        } else {
            if (screenRot == Surface.ROTATION_90) { axisX = SensorManager.AXIS_Z; axisY = SensorManager.AXIS_MINUS_X; }
            else if (screenRot == Surface.ROTATION_270) { axisX = SensorManager.AXIS_MINUS_Z; axisY = SensorManager.AXIS_X; }
        }

        SensorManager.remapCoordinateSystem(rotMatrix, axisX, axisY, remapMatrix);
        SensorManager.getOrientation(remapMatrix, orient);

        double magDeg = Math.toDegrees(orient[0]);
        if (magDeg < 0) magDeg += 360.0;
        double trueDeg = (magDeg + (hasDeclination ? declinationDeg : 0.0) + 360.0) % 360.0;

        JSObject payload = new JSObject();
        payload.put("heading", trueDeg);
        payload.put("magnetic", magDeg);
        payload.put("trueNorth", hasDeclination);
        payload.put("accuracy", lastAccuracy);
        notifyListeners("heading", payload);
    }
}
