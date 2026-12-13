const { parseDocument } = require('htmlparser2');
const { esc } = require('./receiptFormat');

const BRAND_NAME = 'Amana RentalHub NG';
const SITE_URL = 'https://rentalhub.com.ng';
const LOGO_URL = SITE_URL + '/whatsapp-support-logo.png';
const SUPPORT_EMAIL = 'support@rentalhub.com.ng';

const emailBody = html => {
  const value = String(html || '');
  return value.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1] ?? value;
};

function renderBrandedEmail(html, { title = BRAND_NAME, previewText = '', unsubscribeUrl = '' } = {}) {
  const content = emailBody(html);
  const nestedStyles = String(html || '').match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1]
    ?.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)?.join('\n') || '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  ${nestedStyles}
  <style>
    @media only screen and (max-width: 600px) {
      .responsive-table { width:100% !important; }
      .responsive-stack { display:block !important; width:100% !important; }
      .responsive-center { text-align:center !important; }
    }
    @media only screen and (max-width: 480px) {
      .amana-padding, .responsive-padding { padding-left:18px !important; padding-right:18px !important; }
      .responsive-h2 { font-size:22px !important; }
      .responsive-button, .responsive-button a { display:block !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;color:#23354d;font-family:Arial,Helvetica,sans-serif;">
  ${previewText ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(previewText)}</div>` : ''}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;">
    <tr><td align="center" style="padding:24px 10px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;border:1px solid #dbe4ee;background:#fff;">
        <tr><td style="height:5px;background:#f4bd24;font-size:0;line-height:5px;">&nbsp;</td></tr>
        <tr><td class="amana-padding" style="padding:22px 30px;background:#0a1b36;color:#fff;">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td valign="middle" style="padding-right:13px;">
                <img src="${LOGO_URL}" width="44" height="44" alt="" style="display:block;width:44px;height:44px;border:0;border-radius:9px;">
              </td>
              <td valign="middle" style="color:#fff;font-family:Arial,Helvetica,sans-serif;font-weight:700;font-size:21px;line-height:1.25;">${BRAND_NAME}</td>
            </tr>
          </table>
        </td></tr>
        <tr><td class="amana-padding" style="padding:26px 30px 30px;color:#23354d;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;overflow-wrap:break-word;">
          ${content}
        </td></tr>
        <tr><td class="amana-padding" style="padding:18px 30px;background:#f8fafc;border-top:1px solid #dbe4ee;color:#43556d;font:13px/1.6 Arial,Helvetica,sans-serif;">
          <strong style="color:#0a1b36;">${BRAND_NAME}</strong><br>
          <a href="${SITE_URL}" style="color:#155799;">rentalhub.com.ng</a>
          &nbsp;·&nbsp; <a href="mailto:${SUPPORT_EMAIL}" style="color:#155799;">Contact Support</a>
          ${unsubscribeUrl ? `<br><a href="${esc(unsubscribeUrl)}" style="color:#43556d;">Unsubscribe from promotional emails</a>` : ''}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function emailPlainText(html, { unsubscribeUrl = '' } = {}) {
  const blocks = new Set(['p', 'div', 'tr', 'li', 'br', 'h1', 'h2', 'h3', 'h4', 'section']);
  const render = node => {
    if (node.type === 'text') return node.data;
    if (['head', 'script', 'style', 'title'].includes(node.name)) return '';
    const text = (node.children || []).map(render).join('');
    if (node.name === 'a') {
      const url = node.attribs?.href || '';
      return /^https?:\/\//i.test(url) && text.trim() !== url ? text + ' (' + url + ')' : text;
    }
    if (node.name === 'td') return text + ' ';
    return blocks.has(node.name) ? '\n' + text + '\n' : text;
  };
  const body = render(parseDocument(emailBody(html)))
    .split('\n').map(line => line.replace(/[ \t\r]+/g, ' ').trim())
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return [BRAND_NAME, body, SITE_URL + '\nSupport: ' + SUPPORT_EMAIL,
    unsubscribeUrl ? 'Unsubscribe: ' + unsubscribeUrl : ''].filter(Boolean).join('\n\n');
}

module.exports = { BRAND_NAME, SITE_URL, renderBrandedEmail, emailPlainText, emailBody };
