/**
 * Animation d'entrée du CRM, jouée une seule fois par jour et par appareil
 * (pas à chaque nouvel onglet ni à chaque relance de l'app installée).
 * Entièrement en CSS : le script en tête de page marque la session avant le
 * premier affichage, donc aucun flash lors des navigations suivantes.
 * Jamais sur la carte de fidélité (/carte/…), vue par les clients.
 */
export const SCRIPT_INTRO = `try{var j=new Date().toDateString();if(location.pathname.indexOf("/carte/")===0||localStorage.getItem("crm-intro")===j||matchMedia("(prefers-reduced-motion: reduce)").matches){document.documentElement.dataset.intro="vu"}else{localStorage.setItem("crm-intro",j)}}catch(e){document.documentElement.dataset.intro="vu"}`;

export function IntroCRM() {
  return (
    <div className="crm-intro" aria-hidden="true">
      <div className="crm-intro-centre">
        <span className="crm-intro-nom">CRM centralisé</span>
        <span className="crm-intro-ligne"><i /></span>
        <span className="crm-intro-espaces">Maison Maya · Amari · Parfumerie Mobile</span>
      </div>
    </div>
  );
}
