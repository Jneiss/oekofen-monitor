function createAshEmailNotifier({ archive, sendMail }) {
  let sending = false;

  return async function sendDueReminder() {
    const reminder = archive.getFuelTracking();
    if (sending || !sendMail || !reminder.ashDue || !reminder.ashEmail || reminder.ashEmailSent) {
      return { sent: false };
    }

    sending = true;
    try {
      await sendMail({
        to: reminder.ashEmail,
        subject: 'Ökofen: Asche entleeren',
        text: `Die Asche-Erinnerung ist fällig. Seit der letzten Leerung wurden ${reminder.consumedSinceAshKg.toFixed(1)} kg Pellets verbraucht (Schwelle: ${reminder.ashThresholdKg} kg). Bitte die Asche entleeren und im Anlagenmonitor „Asche geleert“ bestätigen.`,
      });
      archive.markAshEmailSent();
      return { sent: true };
    } catch (error) {
      return { sent: false, error };
    } finally {
      sending = false;
    }
  };
}

module.exports = createAshEmailNotifier;