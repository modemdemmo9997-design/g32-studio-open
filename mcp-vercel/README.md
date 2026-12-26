# MCP ส่วนตัวของ G32 Studio

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/modemdemmo9997-design/g32-studio-open/tree/main/mcp-vercel&env=MCP_TOKEN&envDescription=รหัสลับของคุณ%20อย่างน้อย%2016%20ตัว)

1. กดปุ่มด้านบน ล็อกอิน Vercel แล้วตั้ง `MCP_TOKEN` เป็นรหัสลับยาวอย่างน้อย 16 ตัว
2. ใน G32 Studio เปิดตั้งค่า ช่อง "เชื่อมบริการอื่นด้วย MCP" ใส่หนึ่งบรรทัด: `g32 https://โปรเจกต์ของคุณ.vercel.app/mcp รหัสลับ`
3. ถ้าต่อไม่ได้ ให้ดูที่ Vercel → Settings → Deployment Protection ว่าที่อยู่หลักไม่ได้ถูกล็อกด้วย Vercel Authentication

คำสั่งที่มี: อ่านหน้าเว็บ, ดูชื่อคลิป YouTube/TikTok, เวลาไทย
ถ้าตั้ง `DISCORD_WEBHOOK_URL` หรือ `TELEGRAM_BOT_TOKEN` กับ `TELEGRAM_CHAT_ID` จะมีคำสั่งส่งข้อความเพิ่ม (ตั้งแล้ว Redeploy)

## อยากเพิ่มคำสั่งเอง: ก๊อปข้อความนี้ให้ Claude

> ช่วยเพิ่มคำสั่งใน MCP ของฉัน ไฟล์คือ api/mcp.js ในโฟลเดอร์ mcp-vercel ของ github.com/modemdemmo9997-design/g32-studio-open
> เพิ่มเป็นรายการใหม่ใน TOOLS เท่านั้น (name, description, properties, required, run, needs) ห้ามแก้ส่วนตรวจโทเคน
> ความลับให้อ่านจาก process.env ห้ามเขียนในโค้ด แล้วรัน node test.js ให้ผ่านก่อน deploy ขึ้น Vercel
> คำสั่งที่ฉันอยากได้: (พิมพ์ตรงนี้)
