function createAshTestEmailSender(sendMail) {
  return async function sendTestEmail(address) {
    const email = typeof address === 'string' ? address.trim() : '';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Bitte eine gültige E-Mail-Adresse eingeben.');
    }
    if (!sendMail) throw new Error('SMTP-Versand ist nicht konfiguriert.');

    await sendMail({
      to: email,
      subject: 'Ökofen: Test der Asche-Erinnerung',
      text: 'Dies ist eine Test-E-Mail. Der Versand der Asche-Erinnerung ist erreichbar.',
    });
    return { sent: true, to: email };
  };
}

module.exports = createAshTestEmailSender;