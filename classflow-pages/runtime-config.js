/* 临时演示配置：没有 WorkBuddy 测试课堂时，默认使用本机 local-live 后端的 HTTPS 隧道。
   如果拿到测试课堂，把 backend 改成 "workbuddy"、清空 apiBase，或打开页面时加 ?backend=workbuddy。
   隧道 URL 由 localtunnel 生成，重启隧道后会变化。数据只在内存，不写生产数据。 */
window.CLASSFLOW_PAGES_BACKEND = "local";
window.CLASSFLOW_PAGES_API_BASE = "https://two-turtles-exist.loca.lt";
