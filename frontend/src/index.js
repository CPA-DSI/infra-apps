import React from 'react';
import ReactDOM from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import '@fontsource-variable/inter';
// Design system global : chargé une seule fois, avant le CSS des pages
import './styles/theme.css';
import './styles/tones.css';
import './index.css';
import './styles/animations.css';
import './styles/Buttons.css';
import './styles/ModalSystem.css';
import { StyleSheetManager } from 'styled-components';
import isPropValid from '@emotion/is-prop-valid';
import App from './App';

// styled-components v6 transmet toutes les props au DOM. react-data-table-component
// y passe ses options de colonne (center, right, minWidth…), d'où des
// avertissements React : seules les props HTML valides atteignent le DOM.
const shouldForwardProp = (prop, target) => (typeof target === 'string' ? isPropValid(prop) : true);

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <StyleSheetManager shouldForwardProp={shouldForwardProp}>
      <App />
    </StyleSheetManager>
  </React.StrictMode>
);
