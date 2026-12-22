import React from 'react';

// Filet de sécurité : une erreur pendant l'affichage d'une page démonterait toute
// l'application (page blanche). On affiche à la place un message et un bouton
// pour recharger, et l'erreur reste visible dans la console.
// Le parent change la clé à chaque changement de page pour repartir à zéro.
class ErreurAffichage extends React.Component {
  constructor(props) {
    super(props);
    this.state = { erreur: null };
  }

  static getDerivedStateFromError(erreur) {
    return { erreur };
  }

  componentDidCatch(erreur, info) {
    console.error('Erreur d\'affichage :', erreur, info?.componentStack);
  }

  render() {
    const { erreur } = this.state;
    if (!erreur) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 640, margin: '3rem auto', padding: '1.5rem', fontFamily: 'inherit' }}>
        <h1 style={{ fontSize: '1.25rem' }}>Cette page n&apos;a pas pu s&apos;afficher</h1>
        <p>Une erreur est survenue. Rechargez la page ; si le problème persiste, transmettez ce message à la DSI :</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#f5f5f5', padding: '0.75rem', borderRadius: 4 }}>
          {String(erreur?.message || erreur)}
        </pre>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Recharger la page
        </button>
      </div>
    );
  }
}

export default ErreurAffichage;
