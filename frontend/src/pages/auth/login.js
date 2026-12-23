import React, { useState, useCallback, useRef } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { login } from '../../services/api.js';
import { useAuth } from '../../contexts/AuthContext';
import { pageDeRetour } from '../../utils/pageDeRetour';
import Tilt from 'react-parallax-tilt';
import {
  FaEnvelope,
  FaLock,
  FaEye,
  FaEyeSlash,
  FaSpinner,
  FaExclamationCircle,
  FaArrowUp,
  FaDesktop,
  FaTicketAlt,
  FaExchangeAlt,
} from 'react-icons/fa';

import AuthLogo from '../../components/AuthLogo/AuthLogo';
import SelecteurSociete from '../../components/SelecteurSociete/SelecteurSociete';
import { version as APP_VERSION } from '../../../package.json';

// --- IMPORTS CSS ---
import './auth-base.css';
import './login.css';

const MODULES = [
  { icon: FaDesktop, title: 'Parc matériel', text: 'Postes, affectations et historique' },
  { icon: FaTicketAlt, title: 'Tickets et interventions', text: 'Demandes, suivi et solutions' },
  { icon: FaExchangeAlt, title: 'Mouvements', text: 'Arrivées, sorties et documents' },
];

// L'inclinaison du logo est coupée si l'utilisateur limite les animations.
const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const Login = () => {
  const navigate = useNavigate();
  const retour = pageDeRetour(useLocation().state);
  const { checkAuth } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState({ email: '', password: '' });
  const [formError, setFormError] = useState('');
  const [capsLock, setCapsLock] = useState(false);
  const [focusedField, setFocusedField] = useState(null);
  const [reduceMotion] = useState(prefersReducedMotion);
  const passwordRef = useRef(null);

  const validateField = useCallback((name, value) => {
    let error = '';
    switch (name) {
      case 'email':
        if (!value.trim()) {
          error = "L'adresse e-mail est requise";
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          error = 'Veuillez entrer une adresse e-mail valide';
        }
        break;
      case 'password':
        // Pas de règle de longueur à la connexion : elle concerne la création
        // du mot de passe, et bloquerait d'anciens mots de passe plus courts.
        if (!value) {
          error = 'Le mot de passe est requis';
        }
        break;
      default:
        break;
    }
    setErrors((prev) => ({ ...prev, [name]: error }));
    return error === '';
  }, []);

  const handleEmailChange = (e) => {
    const value = e.target.value;
    setEmail(value);
    if (errors.email) validateField('email', value);
  };

  const handlePasswordChange = (e) => {
    const value = e.target.value;
    setPassword(value);
    if (errors.password) validateField('password', value);
  };

  const updateCapsLock = (e) => {
    if (typeof e.getModifierState === 'function') {
      setCapsLock(e.getModifierState('CapsLock'));
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError('');

    const emailValid = validateField('email', email);
    const passwordValid = validateField('password', password);

    if (!emailValid || !passwordValid) {
      return;
    }

    setIsLoading(true);

    try {
      const data = await Promise.race([
        login(email, password),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Le serveur met trop de temps à répondre.')), 10000)),
      ]);

      const authData = await checkAuth();

      const mustChangePwd = Boolean(authData?.must_change_password) || Boolean(data?.user?.must_change_password);

      if (mustChangePwd) {
        navigate('/change-password', { state: { mustChangePassword: mustChangePwd, retour } });
      } else {
        navigate(retour);
      }
    } catch (err) {
      const errorMessage = err.response?.data?.error || err.message || 'Adresse e-mail ou mot de passe incorrect.';
      setFormError(errorMessage);
      // On garde l'e-mail : seul le mot de passe est à ressaisir
      setPassword('');
      setIsLoading(false);
      requestAnimationFrame(() => passwordRef.current?.focus());
    }
  };

  const wrapInputClasses = (fieldName) => {
    const base = 'wrap-input validate-input';
    const isFocused = focusedField === fieldName;
    const hasValue = fieldName === 'email' ? email.trim() !== '' : password !== '';
    const hasError = errors[fieldName];

    return [base, isFocused && 'focus', hasValue && 'has-val', hasError && 'input-error']
      .filter(Boolean)
      .join(' ');
  };

  return (
    <main className="login-container login-page">
      <div className="wrap-login">
        <section className="login-brand-panel" aria-label="Présentation d'InvTech IT">
          <Tilt
            tiltEnable={!reduceMotion}
            tiltMaxAngleX={5}
            tiltMaxAngleY={5}
            scale={1}
            transitionSpeed={600}
          >
            <div className="login-pic">
              <AuthLogo />
            </div>
          </Tilt>
          <div className="brand-text-wrapper login-brand-text-wrapper">
            <span className="brand-text login-brand-text">
              InvTech <span className="text-accent">IT</span>
            </span>
          </div>
          <p className="login-tagline">Le parc informatique, les tickets et les mouvements de la DSI, au même endroit.</p>
          <ul className="login-modules">
            {MODULES.map(({ icon: Icon, title, text }) => (
              <li key={title}>
                <span className="login-module-icon" aria-hidden="true">
                  <Icon />
                </span>
                <span>
                  <b>{title}</b>
                  {text}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <h1 className="login-title">Connexion</h1>
          <p className="login-subtitle">Accédez à votre espace InvTech IT</p>

          {formError && (
            <div className="login-alert" role="alert">
              <FaExclamationCircle aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <p className="login-label" id="login-societe-label">
            Société
          </p>
          <SelecteurSociete ariaLabelledBy="login-societe-label" />

          <label className="login-label" htmlFor="login-email">
            Adresse e-mail
          </label>
          <div className={wrapInputClasses('email')}>
            <input
              id="login-email"
              className={`input-field ${errors.email ? 'input-error' : ''}`}
              type="email"
              name="email"
              placeholder="prenom.nom@exemple.com"
              value={email}
              onChange={handleEmailChange}
              onFocus={() => setFocusedField('email')}
              onBlur={() => setFocusedField(null)}
              aria-invalid={errors.email ? 'true' : 'false'}
              aria-describedby={errors.email ? 'email-error' : undefined}
              autoComplete="email"
              inputMode="email"
              disabled={isLoading}
            />
            <span className="focus-input100 focus-input" aria-hidden="true" />
            <span className="symbol-input100 symbol-input" aria-hidden="true">
              <FaEnvelope aria-hidden="true" />
            </span>
            {errors.email && (
              <span className="error-text" id="email-error" role="alert">
                {errors.email}
              </span>
            )}
          </div>

          <label className="login-label" htmlFor="login-password">
            Mot de passe
          </label>
          <div className={wrapInputClasses('password')}>
            <input
              id="login-password"
              ref={passwordRef}
              className={`input-field ${errors.password ? 'input-error' : ''}`}
              type={showPassword ? 'text' : 'password'}
              name="password"
              value={password}
              onChange={handlePasswordChange}
              onKeyDown={updateCapsLock}
              onKeyUp={updateCapsLock}
              onFocus={() => setFocusedField('password')}
              onBlur={() => {
                setFocusedField(null);
                setCapsLock(false);
              }}
              aria-invalid={errors.password ? 'true' : 'false'}
              aria-describedby={
                [errors.password && 'password-error', capsLock && 'capslock-warning'].filter(Boolean).join(' ') ||
                undefined
              }
              autoComplete="current-password"
              disabled={isLoading}
            />
            <span className="focus-input100 focus-input" aria-hidden="true" />
            <span className="symbol-input100 symbol-input" aria-hidden="true">
              <FaLock aria-hidden="true" />
            </span>
            <span
              className="eye-icon"
              onClick={() => setShowPassword((prev) => !prev)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setShowPassword((prev) => !prev);
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              aria-pressed={showPassword}
            >
              {showPassword ? <FaEyeSlash aria-hidden="true" /> : <FaEye aria-hidden="true" />}
            </span>
            {errors.password && (
              <span className="error-text" id="password-error" role="alert">
                {errors.password}
              </span>
            )}
          </div>
          {capsLock && (
            <p className="login-capslock" id="capslock-warning">
              <FaArrowUp aria-hidden="true" />
              Verrouillage majuscules activé
            </p>
          )}

          <div className="login-links">
            <Link to="/forgot-password" className="forgot-password-link">
              Mot de passe oublié ?
            </Link>
          </div>

          <div className="login-button-wrap">
            <button
              className={`login-button ${isLoading ? 'loading' : ''}`}
              type="submit"
              disabled={isLoading}
              aria-busy={isLoading}
            >
              {isLoading ? (
                <>
                  <FaSpinner className="fa-spinner icon-spin" aria-hidden="true" />
                  <span>Connexion en cours...</span>
                </>
              ) : (
                'Se connecter'
              )}
            </button>
          </div>

          <p className="login-help">Problème de connexion ? Contactez la DSI.</p>
        </form>
      </div>
      <footer className="login-footer">
        <span>© {new Date().getFullYear()} DSI · InvTech IT</span>
        <span>Version {APP_VERSION}</span>
      </footer>
    </main>
  );
};

export default Login;
