import React from "react";
import "../styles/Footer.css";

export default function Footer() {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="footer">
      <div className="footer-container">
        <div className="footer-about">
          <h2 className="footer-title">Guitarras</h2>
          <p className="footer-description">
            Ofrecemos guitarras únicas, diseñadas para que cada instrumento
            cuente o cree el himno único que refleje su identidad y pasión por
            la música.
          </p>
        </div>

        <div className="footer-links">
          <h3 className="footer-subtitle">Sobre nosotros</h3>
          <ul className="footer-link-list">
            <li><span className="footer-link">Cómo funcionamos</span></li>
            <li><span className="footer-link">Alianzas</span></li>
            <li><span className="footer-link">Destacado</span></li>
          </ul>
        </div>
      </div>

      <div className="footer-bottom">
        <p className="footer-bottom-text">© {currentYear} Guitarras. Derechos reservados</p>
        <span className="footer-terms">Términos y condiciones: información próximamente.</span>
      </div>
    </footer>
  );
};

