// src/pages/admin/AdminDonationsPage.jsx
// Admin: fundraising donor list (from the Grow webhook) for thank-yous,
// with call / email / WhatsApp shortcuts and a CSV export.

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchDonations } from '../../data/admin/donationsAdminQueries.js';
import './AdminDonationsPage.css';

const shekels = new Intl.NumberFormat('he-IL', {
  style: 'currency', currency: 'ILS', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

// Israeli mobile 05X… → 9725X… for wa.me links; anything else is left out.
function whatsappNumber(phone) {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (/^05\d{8}$/.test(digits)) return '972' + digits.slice(1);
  if (/^9725\d{8}$/.test(digits)) return digits;
  return null;
}

function receivedLabel(iso) {
  return iso ? new Date(iso).toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—';
}

function downloadCsv(rows) {
  const header = ['שם', 'טלפון', 'מייל', 'סכום', 'תאריך תשלום', 'התקבל'];
  const escape = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = rows.map(d => [d.full_name, d.phone, d.email, d.amount, d.payment_date, receivedLabel(d.received_at)]
    .map(escape).join(','));
  // BOM so Excel opens the Hebrew correctly.
  const blob = new Blob(['\uFEFF' + [header.map(escape).join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `donations-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function AdminDonationsPage() {
  const [donations, setDonations] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState('');

  useEffect(() => {
    fetchDonations()
      .then(setDonations)
      .catch(err => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const total = useMemo(() => donations.reduce((sum, d) => sum + d.amount, 0), [donations]);

  return (
    <div className="admin-donations-page" dir="rtl">
      <header className="admin-header">
        <div className="admin-header__inner">
          <div className="admin-header__right">
            <Link to="/admin" className="admin-back-btn">→ חזרה</Link>
            <h1 className="admin-header__title">תרומות</h1>
          </div>
        </div>
      </header>

      <div className="admin-donations-page__content">
        {loading && <p className="admin-donations-page__msg">טוען...</p>}
        {error   && <p className="admin-donations-page__msg admin-donations-page__msg--error">{error}</p>}

        {!loading && !error && (
          <>
            <div className="admin-donations-summary">
              <p className="admin-donations-summary__total">
                <span>{donations.length} תרומות</span>
                <strong><bdi>{shekels.format(total)}</bdi></strong>
              </p>
              <button
                type="button"
                className="admin-donations-summary__export"
                onClick={() => downloadCsv(donations)}
                disabled={donations.length === 0}
              >
                ייצוא לקובץ CSV
              </button>
            </div>

            <p className="admin-donations-page__note">
              פרטי התורמים נשמרים לתודות ולרשימה פנימית בלבד. לא לפרסם ולא להעביר הלאה.
            </p>

            {donations.length === 0 ? (
              <p className="admin-donations-page__msg">עדיין אין תרומות.</p>
            ) : (
              <ul className="admin-donations-list">
                {donations.map(d => {
                  const wa = whatsappNumber(d.phone);
                  return (
                    <li key={`${d.received_at}-${d.full_name}`} className="admin-donations-item">
                      <div className="admin-donations-item__top">
                        <span className="admin-donations-item__name">{d.full_name ?? 'ללא שם'}</span>
                        <bdi className="admin-donations-item__amount">{shekels.format(d.amount)}</bdi>
                      </div>
                      <div className="admin-donations-item__date">{receivedLabel(d.received_at)}</div>
                      <div className="admin-donations-item__actions">
                        {d.phone && <a href={`tel:${d.phone}`} className="admin-donations-item__link"><bdi>{d.phone}</bdi></a>}
                        {d.email && <a href={`mailto:${d.email}`} className="admin-donations-item__link">{d.email}</a>}
                        {wa && (
                          <a
                            href={`https://wa.me/${wa}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-donations-item__link admin-donations-item__link--wa"
                            aria-label={`וואטסאפ ל${d.full_name ?? 'תורם'}`}
                          >
                            וואטסאפ
                          </a>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
