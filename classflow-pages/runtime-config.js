/* 无 WorkBuddy 测试课堂时的演示后端：
   公共 MQTT broker 作为跨设备消息后端；两个静态页面不需要本地服务器或临时隧道。
   注意：公共 broker 没有鉴权，数据不适合放敏感信息；只用于演示。
   WorkBuddy 可用时，把 backend 改为 "workbuddy" 或打开页面时加 ?backend=workbuddy。 */
window.CLASSFLOW_PAGES_BACKEND = "mqtt";
window.CLASSFLOW_PAGES_BROKER = "wss://broker.emqx.io:8084/mqtt";
