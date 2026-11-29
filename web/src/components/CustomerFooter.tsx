import React from 'react';
import '../styles/customer-footer.css';

export function CustomerFooter() {
  return (
    <footer className="customer-footer">
      <div className="container customer-footer-content">
        <div>
          <strong>UniWeb</strong>
          <p>CNPJ 44.649.340/0001-13</p>
          <p>© {new Date().getFullYear()} UniWeb. Todos os direitos reservados.</p>
        </div>
        <address aria-label="Contato">
          <a href="mailto:bitcrawlerarquitetosoftware@gmail.com">bitcrawlerarquitetosoftware@gmail.com</a>
          <a href="tel:+5579981224253">(79) 98122-4253</a>
        </address>
      </div>
    </footer>
  );
}
