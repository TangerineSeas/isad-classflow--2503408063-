/* 独立教师端/学生端默认使用公共 MQTT 演示后端：
   两个静态页面不需要本机服务器或临时隧道。
   注意：公共 broker 没有鉴权，数据公开，只用于演示。 */
window.CLASSFLOW_PAGES_BACKEND = "mqtt";
window.CLASSFLOW_PAGES_BROKER = "wss://broker.emqx.io:8084/mqtt";
