from machine import Pin
import utime
import network
import urequests
import ujson     

import network
import socket
import time
import json
import os

wlan = None  # varijabla objekat konekcije


def load_config():
    if not "config.json" in os.listdir():
        return None

    with open("config.json", "r") as f:
        try:
            cfg = json.load(f)
            return cfg
        except:
            return None

def connect_to_wifi(ssid, password):
    global wlan
    wlan = network.WLAN(network.STA_IF)
    wlan.active(True)
    wlan.connect(ssid, password)

    print("Connecting to WiFi:", ssid)

    for _ in range(20):     
        if wlan.isconnected():
            print("Connected:", wlan.ifconfig())
            return True
        time.sleep(0.5)

    print("Failed to connect.")
    return False


def url_decode(s):
    out = ""
    i = 0
    while i < len(s):
        if s[i] == "%":
            try:
                out += chr(int(s[i+1:i+3], 16))
                i += 3
            except:
                out += s[i]
                i += 1
        elif s[i] == "+":
            out += " "
            i += 1
        else:
            out += s[i]
            i += 1
    return out


def parse_post(body):
    data = {}
    for pair in body.split("&"):
        if "=" in pair:
            key, value = pair.split("=", 1)
            data[key] = url_decode(value)
    return data


def save_config(cfg):
    data = {
        "ssid": cfg.get("ssid", "n/a"),
        "password": cfg.get("password", "n/a")  
    }

    json_text = json.dumps(data)
 

    with open("config.json", "w") as f:
        f.write(json_text)

    # upisan je config, sada treba da se restartuje nekako
    machine.reset()

   
def start_ap():
        
    SSID = "DjoleIOTConfig"
    PASSWORD = "12345678" 

    """Start the Access Point"""
    ap = network.WLAN(network.AP_IF)
    ap.config(essid=SSID, password=PASSWORD)
    ap.active(True)

    while not ap.active():
        sleep(1)
   
    print('Access Point Active')
    print('Network Config:', ap.ifconfig())
   
    return ap.ifconfig()[0]
def start_server(ip):


    """Start the Web Server"""
    addr = (ip, 80)
    s = socket.socket()
   
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
   
    s.bind(addr)
    s.listen(1)
    print(f'Web server running on http://{ip}')

    while True:
        try:

            conn, client_addr = s.accept()
            print(f'Connection from {client_addr}')
           
            request = conn.recv(4096).decode()
           
            if "POST /save" in request:
               
                if "\r\n\r\n" in request:
                    head, body = request.split("\r\n\r\n", 1)
                else:
                    head = request
                    body = ""

                length = 0
                for line in head.split("\r\n"):
                    if line.lower().startswith("content-length:"):
                        length = int(line.split(":")[1].strip())
                        break

                while len(body) < length:
                    body += conn.recv(16384).decode()

                params = parse_post(body)
                print("Parsed POST:", params)

                save_config(params)

                conn.send("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\nSaved!")
                conn.close()

                time.sleep(1)
                machine.reset()

            else:
                html = """<!DOCTYPE html>
                <html>
                <head> <title>Pico W</title> </head>
                <body>
                    <h1>WiFi Config</h1>
                    <form action="/save" method="post">
                        SSID: <input type="text" name="ssid"><br>
                        Password: <input type="text" name="password"><br>
                        <input type="submit" value="Save">
                    </form>
                </body>
                </html>
                """

                conn.send("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n")
                conn.send(html)
                conn.close()

           
       
        except OSError as e:
            conn.close()
            print('Connection closed')

# glavna funkcija za rad djoleta
def do_djole_stuff():
    threshold = 60
    occupied_time = 0
    check_interval = 1
    limit_time = 10
    status = "Slobodno" 
     
    while True:
        distance = ultra()
        print("Distance:", distance, "cm")
     
        if distance <= threshold:
            occupied_time += check_interval
            if occupied_time >= limit_time:
                if status != "Zauzeto":
                    status = "Zauzeto"
                    print("Status changed to: Zauzeto")
                    send_status_update(status)
                else:
                    print("Status is still: Zauzeto")
            else:
                print(f"Object detected within {threshold} cm (duration: {occupied_time}s)")
        else:
            occupied_time = 0
            if status != "Slobodno":
                status = "Slobodno"
                print("Status changed to: Slobodno")
                send_status_update(status) 
            else:
                print("Status is still: Slobodno")
     
        utime.sleep(check_interval)




# pomocne funkcije za rad djoleta
 
def send_status_update(new_status):
    """Sends the device status to the API endpoint."""
    if not wlan.isconnected():
        print("Cannot send status, WiFi is not connected.")
        return
 
    status_payload = new_status.lower()
 
    payload = {
        "device_id": DEVICE_ID,
        "status": status_payload
    }
    headers = {'Content-Type': 'application/json'}
 
    print(f"Sending status to server: {payload}")
    try:
        response = urequests.post(API_URL, data=ujson.dumps(payload), headers=headers)
        print(f"Server response: {response.status_code} - {response.text}")
        response.close()
    except Exception as e:
        print(f"Error sending status to server: {e}")
 
 
def ultra():
    trigger.low()
    utime.sleep_us(2)
    trigger.high()
    utime.sleep_us(5)
    trigger.low()
 
    while echo.value() == 0:
        signaloff = utime.ticks_us()
    while echo.value() == 1:
        signalon = utime.ticks_us()
 
    timepassed = signalon - signaloff
    distance = (timepassed * 0.0343) / 2
    return distance



# inicijalno podesavanje
API_URL = "https://iot-projekat-8bbb.onrender.com/merenja" # moze ovako, moze i da pokupi sa config stranice, gde upisujes AP podatke
DEVICE_ID = "djole" # ovde umesto stringa uhvati id procesora ili mac adresu
 
trigger = Pin(14, Pin.OUT)
echo = Pin(15, Pin.IN)





# proverimo da li ima config fajl
# ako ima, probamo povezivanje, u petlji, 5 puta, sa pauzom 5sec izmedju
# ako ne uspe, ili nema, idemo u mod za konfigurisanje
# kada dobije config, resetuje se


cfg = load_config()
if cfg and cfg["ssid"] != "n/a":
    print("Config found, loading...")
    count = 5
    while(count>0):
        count = count -1
        success = connect_to_wifi(cfg["ssid"], cfg["password"])
        if success:
            print("WiFi ready, starting normal operation...")
            do_djole_stuff()
            # sada je usao u petlju i radi radi radi...
    #inace, ako je count istekao i nije se nakacio:
    print("Could not connect")
else:
    print("Not yet configured")

# nije poceo da radi, nije pozvan do_djole_stuff()
# znaci da treba da se konfigurise - jer nema config ili nije uspeo connect pa mora config
ip_address = start_ap()
start_server(ip_address)

