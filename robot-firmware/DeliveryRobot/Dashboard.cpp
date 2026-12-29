#include "Dashboard.h"

#include <Arduino.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_http_server.h>

#include "WebPage.h"

static Robot* robot = nullptr;
static SemaphoreHandle_t mutex = nullptr;

void dashboardLock() { xSemaphoreTake(mutex, portMAX_DELAY); }
void dashboardUnlock() { xSemaphoreGive(mutex); }

// ---------------------------------------------------------------- Tuning kept in flash

static Tuning loadTuning() {
  Tuning t;
  Preferences p;
  if (p.begin("robot", true)) {
    t.cruise = p.getFloat("cruise", t.cruise);
    t.kp = p.getFloat("kp", t.kp);
    t.kd = p.getFloat("kd", t.kd);
    p.end();
  }
  return t;
}

static void saveTuning(const Tuning& t) {
  Preferences p;
  if (!p.begin("robot", false)) return;
  p.putFloat("cruise", t.cruise);
  p.putFloat("kp", t.kp);
  p.putFloat("kd", t.kd);
  p.end();
}

// ---------------------------------------------------------------- Messages

static const char* statusName(Status s) {
  switch (s) {
    case Status::EnRoute: return "EN ROUTE";
    case Status::Obstacle: return "OBSTACLE DETECTED";
    case Status::Unloading: return "UNLOADING";
    case Status::Manual: return "MANUAL";
    default: return "IDLE";
  }
}

// Commands: "go 1"  "stop"  "manual"  "auto"  "drive F"  "at 0"  "tune 35 11 0.15"
// Anything else, such as "?", only asks for the status.
static void runCommand(const char* text) {
  int n;
  char c;
  Tuning t;
  bool save = false;
  dashboardLock();
  if (sscanf(text, "go %d", &n) == 1) robot->addStop(n);
  else if (!strcmp(text, "stop")) robot->stop();
  else if (!strcmp(text, "manual")) robot->setManual(true);
  else if (!strcmp(text, "auto")) robot->setManual(false);
  else if (sscanf(text, "drive %c", &c) == 1) robot->drive(c);
  else if (sscanf(text, "at %d", &n) == 1) robot->setPosition(n);
  else if (sscanf(text, "tune %f %f %f", &t.cruise, &t.kp, &t.kd) == 3) save = robot->setTuning(t);
  dashboardUnlock();
  if (save) saveTuning(t);  // after unlocking, because flash is slow
}

static int writeStatus(char* out, size_t size) {
  dashboardLock();
  const Robot r = *robot;  // a copy, so the lock is held only briefly
  dashboardUnlock();
  const Inputs& in = r.inputs();
  char queue[2 * (QUEUE_MAX + 1) + 1] = "";
  for (int i = 0, at = 0; i < r.queued(); i++)
    at += snprintf(queue + at, sizeof(queue) - at, i ? ",%d" : "%d", r.queueAt(i));
  return snprintf(out, size,
                  "{\"status\":\"%s\",\"message\":\"%s\",\"ir\":[%d,%d,%d,%d,%d],\"sonar\":%s,\"cm\":%.0f,"
                  "\"left\":%.0f,\"right\":%.0f,\"servo\":%.0f,\"queue\":[%s],\"last\":%d,\"known\":%s,"
                  "\"cruise\":%.1f,\"kp\":%.1f,\"kd\":%.2f}",
                  statusName(r.status()), r.message(), in.black[0], in.black[1], in.black[2], in.black[3],
                  in.black[4], in.sonarOk ? "true" : "false", in.distanceCm, r.outputs().left,
                  r.outputs().right, r.outputs().servo, queue, r.lastStation(),
                  r.positionKnown() ? "true" : "false", r.tuning().cruise, r.tuning().kp, r.tuning().kd);
}

// ---------------------------------------------------------------- Web server

static esp_err_t onPage(httpd_req_t* req) {
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  return httpd_resp_send(req, WEB_PAGE, HTTPD_RESP_USE_STRLEN);
}

// Every message from the page gets the current status as its reply.
static esp_err_t onSocket(httpd_req_t* req) {
  if (req->method == HTTP_GET) return ESP_OK;  // the opening handshake

  char text[64] = "";
  httpd_ws_frame_t frame = {};
  esp_err_t err = httpd_ws_recv_frame(req, &frame, 0);  // reads only the length
  if (err != ESP_OK) return err;
  if (frame.len >= sizeof(text)) return ESP_FAIL;  // closes the connection
  if (frame.len) {
    frame.payload = (uint8_t*)text;
    err = httpd_ws_recv_frame(req, &frame, sizeof(text) - 1);
    if (err != ESP_OK) return err;
  }
  if (frame.type != HTTPD_WS_TYPE_TEXT) return ESP_OK;
  runCommand(text);

  char reply[512];
  httpd_ws_frame_t answer = {};
  answer.type = HTTPD_WS_TYPE_TEXT;
  answer.payload = (uint8_t*)reply;
  answer.len = writeStatus(reply, sizeof(reply));
  return httpd_ws_send_frame(req, &answer);
}

void dashboardBegin(Robot& r) {
  robot = &r;
  mutex = xSemaphoreCreateMutex();
  robot->setTuning(loadTuning());

  WiFi.mode(WIFI_AP);
  WiFi.setSleep(false);
  if (!WiFi.softAP(WIFI_NAME, WIFI_PASSWORD, WIFI_CHANNEL)) Serial.println("Wi-Fi did not start");

  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.core_id = 0;  // loop() runs on core 1
  config.stack_size = 8192;
  config.lru_purge_enable = true;  // a new phone can replace one that has gone
  httpd_handle_t server = nullptr;
  if (httpd_start(&server, &config) != ESP_OK) {
    Serial.println("The web server did not start");
    return;
  }
  httpd_uri_t page = {};
  page.uri = "/";
  page.method = HTTP_GET;
  page.handler = onPage;
  httpd_register_uri_handler(server, &page);

  httpd_uri_t socket = {};
  socket.uri = "/ws";
  socket.method = HTTP_GET;
  socket.handler = onSocket;
  socket.is_websocket = true;
  httpd_register_uri_handler(server, &socket);

  Serial.printf("Join Wi-Fi \"%s\", then open http://%s\n", WIFI_NAME, WiFi.softAPIP().toString().c_str());
}
