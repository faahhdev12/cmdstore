const axios = require("axios");
const fs = require("fs-extra");
const path = require("path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const SLAP_URL = "https://raw.githubusercontent.com/faahhdev12/cmdstore/refs/heads/main/Image/fun/slap.jpg";
const FB_TOKEN = "6628568379|c1e620fa708a1d5696fb991c1bde5662";
const TEMPLATE_LAYOUT = {
  target: { cx: 0.165, cy: 0.565, r: 0.112 },
  attacker: { cx: 0.615, cy: 0.205, r: 0.125 }
};
async function fetchBuffer(url) {
  const res = await axios.get(url, {
    responseType: "arraybuffer",
    timeout: 20000,
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    }
  });
  return Buffer.from(res.data);
}
function isLikelySilhouette(buf) {
  return !buf || buf.length < 2500;
}
async function getAvatarBuffer(uid, api) {
  const cleanUid = String(uid).trim();
  const candidates = [
    `https://graph.facebook.com/${encodeURIComponent(cleanUid)}/picture?width=512&height=512&access_token=${encodeURIComponent(FB_TOKEN)}`,
    `https://graph.facebook.com/${encodeURIComponent(cleanUid)}/picture?width=512&height=512`,
    `https://mbasic.facebook.com/${encodeURIComponent(cleanUid)}/picture?type=large`
  ];
  if (typeof api?.getAvatarUrl === "function") {
    try {
      const fcaUrl = await api.getAvatarUrl(cleanUid);
      if (fcaUrl) candidates.unshift(fcaUrl);
    } catch (_) {}
  }
  let fallbackBuf = null;
  for (const url of candidates) {
    try {
      const buf = await fetchBuffer(url);
      if (!fallbackBuf) fallbackBuf = buf;
      if (!isLikelySilhouette(buf)) return buf;
    } catch (_) {}
  }
  if (fallbackBuf) return fallbackBuf;
  throw new Error(`Failed to fetch avatar for UID ${cleanUid}`);
}
function drawCircularAvatar(ctx, img, cx, cy, radius) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2, true);
  ctx.closePath();
  ctx.clip();
  const size = radius * 2;
  ctx.drawImage(img, cx - radius, cy - radius, size, size);
  ctx.restore();
}
module.exports = {
  config: {
    name: "slap",
    version: "1.0.2",
    author: "Fahad Islam",
    countDown: 5,
    role: 0,
    category: "fun",
    shortDescription: {
      en: "Slap a tagged or replied user"
    },
    guide: {
      en: "{pn} @tag or reply to a message"
    }
  },
  onStart: async function ({ api, event, message, args }) {
    const cacheDir = path.join(__dirname, "cache");
    await fs.ensureDir(cacheDir);
    const senderID = String(event.senderID);
    let targetID = null;
    if (event.type === "message_reply" && event.messageReply?.senderID) {
      targetID = String(event.messageReply.senderID);
    } else if (event.mentions && Object.keys(event.mentions).length > 0) {
      const mentionKeys = Object.keys(event.mentions);
      targetID = String(mentionKeys[0]);
    } else if (args[0] && /^\d+$/.test(args[0])) {
      targetID = String(args[0]);
    }
    if (!targetID) {
      return message.reply("Reply to someone's message or @tag someone to slap.");
    }
    if (targetID === senderID) {
      return message.reply("You can't slap yourself.");
    }
    const outPath = path.join(cacheDir, `slap_${senderID}_${targetID}_${Date.now()}.png`);
    try {
      const [templateBuf, attackerBuf, targetBuf] = await Promise.all([
        fetchBuffer(SLAP_URL),
        getAvatarBuffer(senderID, api),
        getAvatarBuffer(targetID, api)
      ]);
      const [templateImg, attackerImg, targetImg] = await Promise.all([
        loadImage(templateBuf),
        loadImage(attackerBuf),
        loadImage(targetBuf)
      ]);
      const canvas = createCanvas(templateImg.width, templateImg.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(templateImg, 0, 0);
      const targetR = Math.min(templateImg.width, templateImg.height) * TEMPLATE_LAYOUT.target.r;
      const attackerR = Math.min(templateImg.width, templateImg.height) * TEMPLATE_LAYOUT.attacker.r;
      drawCircularAvatar(
        ctx,
        targetImg,
        templateImg.width * TEMPLATE_LAYOUT.target.cx,
        templateImg.height * TEMPLATE_LAYOUT.target.cy,
        targetR
      );
      drawCircularAvatar(
        ctx,
        attackerImg,
        templateImg.width * TEMPLATE_LAYOUT.attacker.cx,
        templateImg.height * TEMPLATE_LAYOUT.attacker.cy,
        attackerR
      );
      const outBuffer = canvas.toBuffer("image/png");
      await fs.writeFile(outPath, outBuffer);
      const rawMention = event.mentions?.[targetID];
      const mentionText = typeof rawMention === "string" ? rawMention : rawMention?.tag;
      const targetName = (mentionText || "them").replace(/^@/, "");
      await message.reply({
        body: `Slapped @${targetName}!`,
        mentions: [{ tag: `@${targetName}`, id: targetID }],
        attachment: fs.createReadStream(outPath)
      });
    } catch (err) {
      console.error("SLAP CMD ERROR:", err);
      return message.reply("Couldn't generate the slap image (avatar/template fetch failed).");
    } finally {
      fs.remove(outPath).catch(() => {});
    }
  }
};
