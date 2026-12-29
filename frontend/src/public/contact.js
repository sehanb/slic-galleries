/* Official SLIC General contact destinations for the public website's "Get in touch" menu — the ONLY place they are set.
   Use approved official links only (Corporate Communications / Marketing). An empty value hides that option; when all
   are empty the Get in touch button is not shown at all.
     facebook   official Facebook Page URL           e.g. https://www.facebook.com/<official-page>
     instagram  official Instagram profile URL       e.g. https://www.instagram.com/<official-account>
     messenger  official Messenger conversation link e.g. https://m.me/<official-page>
     whatsapp   official WhatsApp link               e.g. https://wa.me/<number in international format, digits only> */
export const CONTACT_LINKS = {
  facebook: 'https://www.facebook.com/SriLankaInsuranceGeneral',
  instagram: 'https://www.instagram.com/slicgeneral/',
  messenger: 'https://m.me/SriLankaInsuranceGeneral',
  whatsapp: 'https://wa.me/94767357357',
};

/** Only https links count as configured (never javascript:, data: or relative values). */
export const contactUrl = key => { const u = String(CONTACT_LINKS[key] || '').trim(); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; };
