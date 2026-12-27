import { QRCodeSVG } from 'qrcode.react';
import { pickIssueText } from './localizeIssue';
import { normalizeCategoryKey } from './constants';
import { forwardRef } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * 1080×1080 share card rendered off-screen and rasterised with html-to-image.
 * No money anywhere. Hindi renders with the loaded Noto Sans Devanagari.
 */
export const ShareCardRender = forwardRef(function ShareCardRender({ issue: rawIssue, lang = 'en' }, ref) {
  const { i18n } = useTranslation();
  const t = i18n.getFixedT(lang);
  const issue = pickIssueText(rawIssue, lang);
  const url = window.location.origin + '/issues/' + issue._id;
  const preview = ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname);
  const title = issue.title ?? '';
  const city = issue.topic || issue.location?.city || '';
  const photo = issue.photos?.[0];

  return (
    <div
      ref={ref}
      aria-hidden="true" lang={lang}
      style={{
        position: 'fixed',
        left: '-12000px',
        top: 0,
        width: 1080,
        height: 1080,
        fontFamily: "'DM Sans', 'Noto Sans Devanagari', system-ui, sans-serif",
        background: 'linear-gradient(150deg, #082d27 0%, #0e483e 45%, #18594b 100%)',
        color: '#f8fafc',
        display: 'flex',
        flexDirection: 'column',
        padding: 72,
        boxSizing: 'border-box',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div
          style={{
            width: 56, height: 56, borderRadius: 16,
            background: 'linear-gradient(135deg, #ffb03c, #ffda95)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 30, fontWeight: 800, color: '#0f172a',
          }}
        >
          स
        </div>
        <div>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.01em' }}>{t('app.name')}</div>
          <div style={{ fontSize: 18, color: '#c6ddd4' }}>{t('share.cardBrand')}</div>
        </div>
        <div
          style={{
            marginLeft: 'auto', fontSize: 20, fontWeight: 700, padding: '10px 22px',
            borderRadius: 999, background: '#ffdc9d', color: '#173b32',
          }}
        >
          {t(`issues.statuses.${issue.status}`)}
        </div>
      </div>

      {photo && (
        <img
          src={photo}
          crossOrigin="anonymous"
          alt=""
          onError={(e) => { e.currentTarget.style.display = 'none'; }}
          style={{ width: '100%', height: 235, flexShrink: 0, objectFit: 'cover', borderRadius: 24, marginTop: 40 }}
        />
      )}

      <div style={{ marginTop: photo ? 26 : 88, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 23, fontWeight: 700, color: '#5eead4', textTransform: 'uppercase', letterSpacing: '.08em' }}>
        {t(`issues.categories.${normalizeCategoryKey(issue.category)}`)}{city ? ` · ${city}` : ''}
      </div>
      <div
        style={{
          marginTop: 20, fontSize: photo ? 43 : title.length > 90 ? 56 : 68, fontWeight: 800, lineHeight: 1.23, overflowWrap: 'anywhere',
          display: '-webkit-box', WebkitLineClamp: photo ? 4 : 5, WebkitBoxOrient: 'vertical', overflow: 'hidden',
        }}
      >
        {title}
      </div>

      <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 32, paddingTop: 34, borderTop: '2px solid #4f8076' }}>
        <div style={{ display: 'flex', flexShrink: 0, borderRadius: 16, overflow: 'hidden', background: '#fff' }}>
          <QRCodeSVG value={url} size={180} marginSize={4} level="M" fgColor="#082d27" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 24, color: '#73e6ca', fontWeight: 700 }}>
            {t('share.cardSupporters', { count: issue.supporterCount ?? 0 })}
          </div>
          <div style={{ fontSize: 32, fontWeight: 800, lineHeight: 1.3, marginTop: 12 }}>
            {preview ? t('share.localPreview') : t('share.scan')}
          </div>
          <div style={{ fontSize: 20, color: '#dcece6', marginTop: 10, overflowWrap: 'anywhere' }}>{window.location.host}</div>
          <div style={{ fontSize: 18, color: '#c6ddd4', marginTop: 12 }}>{t('share.cardDisclaimer')}</div>
        </div>
      </div>
    </div>
  );
});

export async function shareCardPng(node) {
  await document.fonts.ready;
  const { toPng } = await import('html-to-image');
  return toPng(node, { width: 1080, height: 1080, pixelRatio: 1, style: { position: 'static', left: 'auto', top: 'auto' } });
}
