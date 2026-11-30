import React, { useState, useEffect, useMemo, useCallback } from 'react';
import Chart from 'react-apexcharts';
import { Link } from 'react-router-dom';
import { fetchUsers } from '../../services/api';
import { ROLES } from '../../config/api';
import { cssVar } from '../../styles/cssVar';
import './MailChartFromAPI.css';

const FONT_FAMILY = "'Inter Variable', system-ui, sans-serif";

// Même cadence que le tableau de bord Interventions
export const ACTUALISATION_MS = 5 * 60 * 1000;

// Couleurs du thème (ApexCharts a besoin de valeurs résolues)
const getMailChartColors = () => ({
  text: cssVar('--color-text-main'),
  textSub: cssVar('--color-text-sub'),
  textMuted: cssVar('--color-text-muted'),
  border: cssVar('--color-border'),
  bg: cssVar('--color-bg'),
  brandStart: cssVar('--color-brand-start'),
  brandEnd: cssVar('--color-brand-end'),
  // Une même donnée garde la même teinte dans les cartes et les graphiques
  verified: cssVar('--color-success'),
  unverified: cssVar('--color-warning'),
  noEmail: cssVar('--color-danger'),
});

const pct = (num, den) => (den > 0 ? Math.round((num / den) * 100) : 0);
const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;
const userLabel = (user) => user.materiel?.utilisateur || `N° ${user.id_n}`;
// Lien vers MailInfo, recherche pré-remplie (nom, sinon numéro)
const userLink = (user) =>
  `/MailInfo?${new URLSearchParams({ recherche: user.materiel?.utilisateur || String(user.id_n) })}`;
const formatTime = (date) => date?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// Tranches du graphique « emails par utilisateur »
const EMAIL_COUNT_BUCKETS = ['0', '1', '2', '3+'];
const bucketOf = (count) => (count >= 3 ? '3+' : String(count));

const RefreshIcon = ({ spinning = false }) => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    className={spinning ? 'mailchart-spin' : undefined}
  >
    <polyline points="23 4 23 10 17 10" />
    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
  </svg>
);

const MailIcon = () => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <path d="M22 7l-10 7L2 7" />
  </svg>
);

const MailChartFromAPI = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Premier chargement : écran de chargement. Actualisation : les graphiques
  // restent affichés, seule l'icône du bouton tourne.
  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const data = await fetchUsers();
      setUsers(Array.isArray(data) ? data : []);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.message || 'Erreur lors du chargement des données');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => loadData({ silent: true }), ACTUALISATION_MS);
    return () => clearInterval(timer);
  }, [loadData]);

  // Les comptes désactivés ne comptent ni dans les statistiques ni dans les anomalies
  const activeUsers = useMemo(() => users.filter((u) => u.is_active !== false), [users]);
  const inactiveCount = users.length - activeUsers.length;

  const emailStats = useMemo(() => {
    let verified = 0;
    let unverified = 0;
    const emailCountBuckets = Object.fromEntries(EMAIL_COUNT_BUCKETS.map((b) => [b, 0]));
    const roleCounts = {};
    const issues = {
      noEmail: [],
      primaryUnverified: [],
      noPrimary: [],
      multiplePrimary: [],
    };

    activeUsers.forEach((user) => {
      const emails = user.emails || [];
      const role = user.role || 'USER';

      if (!roleCounts[role]) {
        roleCounts[role] = { verified: 0, unverified: 0 };
      }

      emails.forEach((email) => {
        if (email.is_verified) {
          verified++;
          roleCounts[role].verified++;
        } else {
          unverified++;
          roleCounts[role].unverified++;
        }
      });

      emailCountBuckets[bucketOf(emails.length)]++;

      // Anomalies à traiter
      const primaries = emails.filter((e) => e.is_primary);
      if (emails.length === 0) {
        issues.noEmail.push(user);
      } else if (primaries.length === 0) {
        issues.noPrimary.push(user);
      } else if (primaries.length > 1) {
        issues.multiplePrimary.push(user);
      }
      if (primaries.some((e) => !e.is_verified)) {
        issues.primaryUnverified.push(user);
      }
    });

    const knownRoles = Object.keys(ROLES);
    const otherRoles = Object.keys(roleCounts).filter((role) => !knownRoles.includes(role));
    const roleBreakdown = [...knownRoles, ...otherRoles]
      .filter((role) => roleCounts[role])
      .map((role) => ({
        role,
        label: ROLES[role]?.label || role,
        verified: roleCounts[role].verified,
        unverified: roleCounts[role].unverified,
      }));

    return {
      verified,
      unverified,
      emailCountBuckets,
      roleBreakdown,
      issues,
      // Un utilisateur peut cumuler plusieurs anomalies : on compte aussi les personnes
      usersWithIssues: new Set(Object.values(issues).flat().map((u) => u.id_n)).size,
      totalEmails: verified + unverified,
      totalUsers: activeUsers.length,
      usersWithoutEmail: emailCountBuckets['0'],
      usersWithMultipleEmails: emailCountBuckets['2'] + emailCountBuckets['3+'],
    };
  }, [activeUsers]);

  const chartColors = useMemo(() => getMailChartColors(), []);

  // --- Donut : statut de vérification (emails uniquement) ---
  const donutVerificationOptions = useMemo(
    () => ({
      chart: {
        type: 'donut',
        fontFamily: FONT_FAMILY,
        animations: { enabled: true, easing: 'easeinout', speed: 800 },
      },
      colors: [chartColors.verified, chartColors.unverified],
      labels: ['Vérifiés', 'Non vérifiés'],
      dataLabels: {
        enabled: true,
        formatter: (val) => `${Number.isFinite(val) ? val.toFixed(1) : '0'}%`,
        style: { fontSize: '11px', colors: [chartColors.bg] },
      },
      plotOptions: {
        pie: {
          donut: {
            size: '68%',
            labels: {
              show: true,
              name: { show: true, color: chartColors.textSub, fontSize: '12px' },
              value: {
                show: true,
                color: chartColors.text,
                fontSize: '14px',
                fontWeight: 700,
                formatter: (val) => `${val}`,
              },
              total: {
                show: true,
                label: 'Emails',
                color: chartColors.textSub,
                formatter: (w) => w.globals.seriesTotals.reduce((a, b) => a + b, 0),
              },
            },
          },
        },
      },
      tooltip: { theme: 'dark', y: { formatter: (val) => plural(val, 'email') } },
      legend: { show: true, position: 'bottom', fontSize: '12px', markers: { width: 10, height: 10, radius: 2 } },
      stroke: { width: 2, colors: [chartColors.bg] },
    }),
    [chartColors]
  );

  const donutVerificationSeries = useMemo(
    () => [emailStats.verified, emailStats.unverified],
    [emailStats]
  );

  // --- Barres : nombre d'emails par utilisateur ---
  const barEmailCountOptions = useMemo(
    () => ({
      chart: {
        type: 'bar',
        fontFamily: FONT_FAMILY,
        animations: { enabled: true, easing: 'easeinout', speed: 800 },
        toolbar: { show: false },
      },
      // « 0 email » ressort en rouge, les autres tranches dans la couleur de marque
      colors: [chartColors.noEmail, chartColors.brandStart, chartColors.brandStart, chartColors.brandStart],
      plotOptions: {
        bar: { borderRadius: 6, columnWidth: '50%', distributed: true },
      },
      dataLabels: {
        enabled: true,
        style: { fontSize: '11px', colors: [chartColors.bg] },
      },
      legend: { show: false },
      xaxis: {
        categories: EMAIL_COUNT_BUCKETS.map((b) => (b === '1' || b === '0' ? `${b} email` : `${b} emails`)),
        labels: { style: { fontSize: '11px', colors: chartColors.textSub, fontWeight: 500 } },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        labels: {
          style: { fontSize: '11px', colors: chartColors.textSub },
          formatter: (val) => (Number.isInteger(val) ? val : ''),
        },
        title: { text: 'Utilisateurs', style: { fontSize: '11px', color: chartColors.textMuted } },
      },
      tooltip: {
        theme: 'dark',
        y: {
          formatter: (val) => `${plural(val, 'utilisateur')} (${pct(val, emailStats.totalUsers)}%)`,
        },
      },
      grid: { borderColor: chartColors.border, strokeDashArray: 4 },
    }),
    [chartColors, emailStats.totalUsers]
  );

  const barEmailCountSeries = useMemo(
    () => [{ name: 'Utilisateurs', data: EMAIL_COUNT_BUCKETS.map((b) => emailStats.emailCountBuckets[b]) }],
    [emailStats.emailCountBuckets]
  );

  // --- Barres empilées : vérification par rôle ---
  const barRoleOptions = useMemo(
    () => ({
      chart: {
        type: 'bar',
        fontFamily: FONT_FAMILY,
        animations: { enabled: true, easing: 'easeinout', speed: 800 },
        toolbar: { show: false },
        stacked: true,
      },
      colors: [chartColors.verified, chartColors.unverified],
      plotOptions: {
        bar: { borderRadius: 6, horizontal: false, columnWidth: '45%' },
      },
      dataLabels: { enabled: false },
      xaxis: {
        categories: emailStats.roleBreakdown.map((r) => r.label),
        labels: { style: { fontSize: '11px', colors: chartColors.textSub, fontWeight: 500 } },
        axisBorder: { show: false },
        axisTicks: { show: false },
      },
      yaxis: {
        labels: {
          style: { fontSize: '11px', colors: chartColors.textSub },
          formatter: (val) => (Number.isInteger(val) ? val : ''),
        },
        title: { text: "Nombre d'emails", style: { fontSize: '11px', color: chartColors.textMuted } },
      },
      tooltip: {
        theme: 'dark',
        y: {
          // Taux rapporté au total du rôle : lisible même pour un petit effectif
          formatter: (val, { dataPointIndex }) => {
            const r = emailStats.roleBreakdown[dataPointIndex];
            const total = r ? r.verified + r.unverified : 0;
            return `${plural(val, 'email')} (${pct(val, total)}%)`;
          },
        },
      },
      legend: { show: true, position: 'top', fontSize: '11px', markers: { width: 10, height: 10, radius: 2 } },
      grid: { borderColor: chartColors.border, strokeDashArray: 4 },
    }),
    [emailStats.roleBreakdown, chartColors]
  );

  const barRoleSeries = useMemo(
    () => [
      { name: 'Vérifiés', data: emailStats.roleBreakdown.map((r) => r.verified) },
      { name: 'Non vérifiés', data: emailStats.roleBreakdown.map((r) => r.unverified) },
    ],
    [emailStats.roleBreakdown]
  );

  const metricCards = useMemo(
    () => [
      { label: 'Total Emails', value: emailStats.totalEmails, icon: '📧', colorClass: 'purple' },
      {
        label: 'Vérifiés',
        value: emailStats.verified,
        percent: pct(emailStats.verified, emailStats.totalEmails),
        icon: '✅',
        colorClass: 'green',
      },
      {
        label: 'Non Vérifiés',
        value: emailStats.unverified,
        percent: pct(emailStats.unverified, emailStats.totalEmails),
        icon: '⚠️',
        colorClass: 'amber',
      },
      {
        label: 'Sans Email',
        value: emailStats.usersWithoutEmail,
        percent: pct(emailStats.usersWithoutEmail, emailStats.totalUsers),
        icon: '🚫',
        colorClass: 'red',
      },
      {
        label: 'Utilisateurs Multi-emails',
        value: emailStats.usersWithMultipleEmails,
        percent: pct(emailStats.usersWithMultipleEmails, emailStats.totalUsers),
        icon: '👥',
        colorClass: 'violet',
      },
    ],
    [emailStats]
  );

  const issueItems = useMemo(
    () => [
      { key: 'primaryUnverified', label: 'Email principal non vérifié', tone: 'amber', users: emailStats.issues.primaryUnverified },
      { key: 'noEmail', label: 'Sans email', tone: 'red', users: emailStats.issues.noEmail },
      { key: 'noPrimary', label: 'Aucun email principal', tone: 'red', users: emailStats.issues.noPrimary },
      { key: 'multiplePrimary', label: 'Plusieurs emails principaux', tone: 'red', users: emailStats.issues.multiplePrimary },
    ],
    [emailStats.issues]
  );
  const totalIssues = issueItems.reduce((sum, item) => sum + item.users.length, 0);

  const header = (subtitle, actions = null) => (
    <div className="mailchart-header">
      <div className="mailchart-header-left">
        <div className="mailchart-icon-box">
          <MailIcon />
        </div>
        <div>
          <h3 className="mailchart-title">Statistiques Emails</h3>
          <p className="mailchart-subtitle">{subtitle}</p>
        </div>
      </div>
      {actions}
    </div>
  );

  if (loading) {
    return (
      <div className="mailchart-container">
        {header('Chargement des données...')}
        <div className="mailchart-loading-container">
          <div className="mailchart-spinner" />
          <p className="mailchart-loading-text">Chargement des statistiques emails...</p>
        </div>
      </div>
    );
  }

  if (error && users.length === 0) {
    return (
      <div className="mailchart-container">
        {header('Erreur de chargement')}
        <div className="mailchart-error-container">
          <p className="mailchart-error-message">{error}</p>
          <button type="button" className="mailchart-retry-button" onClick={() => loadData()}>
            <RefreshIcon />
            Réessayer
          </button>
        </div>
      </div>
    );
  }

  const headerActions = (
    <div className="mailchart-footer-right">
      {lastUpdated && (
        <span className="mailchart-timestamp">Maj {formatTime(lastUpdated)}</span>
      )}
      <button
        type="button"
        className="mailchart-icon-button"
        onClick={() => loadData({ silent: true })}
        disabled={refreshing}
        title="Actualiser"
        aria-label="Actualiser"
      >
        <RefreshIcon spinning={refreshing} />
      </button>
    </div>
  );

  if (activeUsers.length === 0) {
    return (
      <div className="mailchart-container">
        {header('Aucune donnée', headerActions)}
        <div className="mailchart-error-container">
          <p className="mailchart-error-message">
            {users.length === 0 ? 'Aucun utilisateur enregistré.' : 'Aucun utilisateur actif.'}
          </p>
        </div>
      </div>
    );
  }

  const subtitle = [
    emailStats.totalUsers > 1
      ? `${emailStats.totalUsers} utilisateurs actifs`
      : `${emailStats.totalUsers} utilisateur actif`,
    plural(emailStats.totalEmails, 'email'),
    inactiveCount > 1 && `${inactiveCount} comptes désactivés exclus`,
    inactiveCount === 1 && '1 compte désactivé exclu',
  ].filter(Boolean).join(' · ');

  return (
    <div className="mailchart-container">
      {header(subtitle, headerActions)}

      {error && (
        <p className="mailchart-inline-error" role="alert">
          Actualisation impossible : {error}. Dernières données : {formatTime(lastUpdated)}.
        </p>
      )}

      <div className="mailchart-badge-wrapper">
        {metricCards.map((card) => (
          <div key={card.label} className={`mailchart-metric-card mailchart-metric-card--${card.colorClass}`}>
            <div className="mailchart-metric-header">
              <span className="mailchart-metric-icon" aria-hidden="true">{card.icon}</span>
              <span className="mailchart-metric-label">{card.label}</span>
            </div>
            <div className="mailchart-metric-value">{card.value}</div>
            {card.percent !== undefined && (
              <span className="mailchart-metric-pct">{card.percent}%</span>
            )}
          </div>
        ))}
      </div>

      <div className="mailchart-chart-grid">
        <div className="mailchart-chart-item">
          <h4 className="mailchart-section-title">Statut de vérification des emails</h4>
          <div className="mailchart-chart-container">
            {emailStats.totalEmails > 0 ? (
              <Chart options={donutVerificationOptions} series={donutVerificationSeries} type="donut" height={320} />
            ) : (
              <p className="mailchart-empty">Aucun email enregistré</p>
            )}
          </div>
        </div>
        <div className="mailchart-chart-item">
          <h4 className="mailchart-section-title">Nombre d'emails par utilisateur</h4>
          <div className="mailchart-chart-container">
            <Chart options={barEmailCountOptions} series={barEmailCountSeries} type="bar" height={320} />
          </div>
        </div>
      </div>

      {emailStats.roleBreakdown.length > 0 && emailStats.totalEmails > 0 && (
        <div className="mailchart-bar-section">
          <h4 className="mailchart-section-title">Vérification par rôle</h4>
          <div className="mailchart-chart-container">
            <Chart options={barRoleOptions} series={barRoleSeries} type="bar" height={260} />
          </div>
        </div>
      )}

      <div className="mailchart-issues">
        <h4 className="mailchart-section-title">
          À traiter
          <span className={`mailchart-issues-total${totalIssues === 0 ? ' mailchart-issues-total--ok' : ''}`}>
            {totalIssues === 0
              ? 'Rien à signaler'
              : `${plural(totalIssues, 'anomalie')} · ${plural(emailStats.usersWithIssues, 'utilisateur')}`}
          </span>
        </h4>
        <ul className="mailchart-issues-list">
          {issueItems.map((item) => (
            <li key={item.key} className="mailchart-issue">
              {item.users.length > 0 ? (
                <details>
                  <summary className="mailchart-issue-row">
                    <span className={`mailchart-issue-dot mailchart-issue-dot--${item.tone}`} aria-hidden="true" />
                    <span className="mailchart-issue-label">{item.label}</span>
                    <span className={`mailchart-issue-count mailchart-issue-count--${item.tone}`}>{item.users.length}</span>
                  </summary>
                  <ul className="mailchart-issue-users">
                    {item.users.map((user) => (
                      <li key={user.id_n}>
                        <Link to={userLink(user)} className="mailchart-issue-link">{userLabel(user)}</Link>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <div className="mailchart-issue-row mailchart-issue-row--ok">
                  <span className="mailchart-issue-dot mailchart-issue-dot--ok" aria-hidden="true" />
                  <span className="mailchart-issue-label">{item.label}</span>
                  <span className="mailchart-issue-count">0</span>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default MailChartFromAPI;
