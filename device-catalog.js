const definitions = {
  outside: { label: 'Außentemperatur', type: 'temperature', source: 'CAPPL:LOCAL.L_aussentemperatur_ist' },
  peStatus: { label: 'Kesselstatus', type: 'options', source: 'CAPPL:FA[0].L_kesselstatus' },
  peBoilerTemp: { label: 'Kesseltemperatur', type: 'temperature', source: 'CAPPL:FA[0].L_kesseltemperatur', setpoint: 'CAPPL:FA[0].L_kesseltemperatur_soll_anzeige' },
  peFlueGasTemp: { label: 'Abgastemperatur', type: 'temperature', source: 'CAPPL:FA[0].L_abgastemperatur' },
  peFireboxTemp: { label: 'Feuerraumtemperatur', type: 'temperature', source: 'CAPPL:FA[0].L_feuerraumtemperatur', setpoint: 'CAPPL:FA[0].L_feuerraumtemperatur_soll' },
  peFeedTime: { label: 'Einschubzeit', type: 'number', source: 'CAPPL:FA[0].L_einschublaufzeit' },
  pePauseTime: { label: 'Pausenzeit', type: 'number', source: 'CAPPL:FA[0].L_pausenzeit' },
  peFanSpeed: { label: 'Lüfterdrehzahl', type: 'number', source: 'CAPPL:FA[0].L_luefterdrehzahl' },
  peExhaustFanSpeed: { label: 'Abgasgebläsedrehzahl', type: 'number', source: 'CAPPL:FA[0].L_saugzugdrehzahl' },
  peVacuum: { label: 'Unterdruck', type: 'number', source: 'CAPPL:FA[0].L_unterdruck' },
  peCirculationSpeed: { label: 'Umwälzpumpendrehzahl', type: 'number', source: 'CAPPL:FA[0].L_drehzahl_uw_ist' },
  peBurnerContact: { label: 'Brennerkontakt', type: 'options', source: 'CAPPL:FA[0].L_br1' },
  peRoomExtraction: { label: 'Raumentnahme-Sensor', type: 'options', source: 'CAPPL:FA[0].L_kap_sensor_raumentnahme' },
  peIntermediateSensor: { label: 'Zwischenbehälter-Sensor', type: 'options', source: 'CAPPL:FA[0].L_kap_sensor_zwischenbehaelter' },
  peFireFlap: { label: 'Brandschutzklappe', type: 'options', source: 'CAPPL:FA[0].L_bsk_status' },
  peLegacyBoiler: { label: 'Bestandskessel', type: 'options', source: 'CAPPL:FA[0].L_alterkessel' },
  peIgnitionTemp: { label: 'Zündtemperatur', type: 'temperature', source: 'CAPPL:FA[0].L_agt_zuend_flammueb' },
  peFillLevel: { label: 'Füllstand aktuell', type: 'number', source: 'CAPPL:FA[0].L_fuellstand_aktuell' },
  peIntermediateFill: { label: 'Zwischenbehälter-Füllstand', type: 'number', source: 'CAPPL:FA[0].L_zwischenbehaelter_aktuell' },
  pePelletLevel: { label: 'Pellet-Füllstand', type: 'number', source: 'CAPPL:FA[0].L_pelletsfuellstand' },
  peFreshAirSpeed: { label: 'Frischwasser-Drehzahl', type: 'number', source: 'CAPPL:FA[0].L_luefterdrehzahl' },
  peFreshWaterTemp: { label: 'Frischwasser-Temperatur', type: 'number', source: 'CAPPL:FA[0].L_reserve_temp1', setpoint: 'CAPPL:FA[0].frischwasser_soll_temp' },
  peAshAugerSpeed: { label: 'Ascheschneckendrehzahl', type: 'number', source: 'CAPPL:FA[0].L_drehzahl_ascheschnecke_ist' },
  peBurnerStarts: { label: 'Brennerstarts', type: 'number', source: 'CAPPL:FA[0].L_brennerstarts' },
  peBurnerRuntime: { label: 'Brennerlaufzeit', type: 'number', source: 'CAPPL:FA[0].L_brennerlaufzeit_anzeige' },
  peAverageRuntime: { label: 'Mittlere Laufzeit', type: 'number', source: 'CAPPL:FA[0].L_mittlere_laufzeit' },
  peIdleTime: { label: 'Stillstandszeit', type: 'number', source: 'CAPPL:FA[0].L_sillstandszeit' },
  peIgnitionCount: { label: 'Anzahl Zündungen', type: 'number', source: 'CAPPL:FA[0].L_anzahl_zuendung' },
  peSuctionInterval: { label: 'Saugintervall', type: 'number', source: 'CAPPL:FA[0].L_saugintervall' },
  peTurbineOutput: { label: 'Saugturbine', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[0]' },
  peGlowPlug: { label: 'Glühstab', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[1]' },
  peCleaningMotor: { label: 'Reinigungsmotor', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[5]' },
  peRoomExtractionMotor: { label: 'Raumaustragungsmotor', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[8]' },
  peReserveMotor: { label: 'Reservemotor', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[3]' },
  peFeedMotor: { label: 'Einschubmotor', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[11]' },
  peAshMotor: { label: 'Aschemotor', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[2]' },
  peSolenoid: { label: 'Magnetventil', type: 'options', source: 'CAPPL:FA[0].ausgang_motor[4]' },
  peFaultRelay: { label: 'Störmelderelais', type: 'options', source: 'CAPPL:FA[0].ausgang_stoermelderelais' },
  bufferTop: { label: 'Puffer oben', type: 'temperature', source: 'CAPPL:LOCAL.L_pu[0].einschaltfuehler_ist', setpoint: 'CAPPL:LOCAL.L_pu[0].einschaltfuehler_soll' },
  bufferBottom: { label: 'Puffer unten', type: 'temperature', source: 'CAPPL:LOCAL.L_pu[0].ausschaltfuehler_ist', setpoint: 'CAPPL:LOCAL.L_pu[0].ausschaltfuehler_soll' },
  bufferPump: { label: 'Pufferpumpe', type: 'number', source: 'CAPPL:LOCAL.L_pu[0].pumpe' },
  hotWaterIn: { label: 'Warmwasser Eintritt', type: 'temperature', source: 'CAPPL:LOCAL.L_ww[0].einschaltfuehler_ist', setpoint: 'CAPPL:LOCAL.L_ww[0].temp_soll' },
  hotWaterOut: { label: 'Warmwasser Austritt', type: 'temperature', source: 'CAPPL:LOCAL.L_ww[0].ausschaltfuehler_ist', setpoint: 'CAPPL:LOCAL.L_ww[0].temp_soll' },
  hotWaterPump: { label: 'Warmwasserpumpe', type: 'options', source: 'CAPPL:LOCAL.L_ww[0].pumpe' },
  heatingFlow: { label: 'Heizkreis Vorlauf', type: 'temperature', source: 'CAPPL:LOCAL.L_hk[0].vorlauftemp_ist', setpoint: 'CAPPL:LOCAL.L_hk[0].vorlauftemp_soll' },
  roomTemp: { label: 'Raumtemperatur', type: 'temperature', source: 'CAPPL:LOCAL.L_hk[0].raumtemp_ist', setpoint: 'CAPPL:LOCAL.L_hk[0].raumtemp_soll' },
  heatingPump: { label: 'Heizkreispumpe', type: 'options', source: 'CAPPL:LOCAL.L_hk[0].pumpe' },
  transferPump: { label: 'Zubringerpumpe', type: 'options', source: 'CAPPL:LOCAL.L_zubrp[0].pumpe' },
};

const groups = {
  'Pellematic Messwerte': [
    'peStatus', 'peBoilerTemp', 'peFlueGasTemp', 'peFireboxTemp', 'peFeedTime', 'pePauseTime',
    'peFanSpeed', 'peExhaustFanSpeed', 'peVacuum', 'peCirculationSpeed', 'peBurnerContact',
    'peRoomExtraction', 'peIntermediateSensor', 'peFireFlap', 'peLegacyBoiler', 'peIgnitionTemp',
    'peFillLevel', 'peIntermediateFill', 'pePelletLevel', 'peFreshAirSpeed', 'peFreshWaterTemp',
    'peAshAugerSpeed', 'peBurnerStarts', 'peBurnerRuntime', 'peAverageRuntime', 'peIdleTime',
    'peIgnitionCount', 'peSuctionInterval', 'peTurbineOutput', 'peGlowPlug', 'peCleaningMotor',
    'peRoomExtractionMotor', 'peReserveMotor', 'peFeedMotor', 'peAshMotor', 'peSolenoid', 'peFaultRelay',
  ],
  'Warmwasser 1': ['outside', 'bufferTop', 'bufferBottom', 'bufferPump', 'hotWaterIn', 'hotWaterOut', 'hotWaterPump'],
  'Heizkreis 1': ['outside', 'bufferTop', 'bufferBottom', 'bufferPump', 'heatingFlow', 'roomTemp', 'heatingPump'],
  Zubringerpumpe: ['transferPump'],
  Saugturbine: [
    'peStatus', 'peBoilerTemp', 'peFlueGasTemp', 'peFireboxTemp', 'peFeedTime', 'pePauseTime',
    'peFanSpeed', 'peExhaustFanSpeed', 'peVacuum', 'peSuctionInterval',
  ],
};

const metricMap = new Map();
for (const [group, ids] of Object.entries(groups)) {
  for (const id of ids) {
    const definition = definitions[id];
    const channels = [
      { key: id, label: definition.label, source: definition.source },
      ...(definition.setpoint ? [{ key: `${id}.setpoint`, label: `${definition.label} Soll`, source: definition.setpoint }] : []),
    ];

    for (const channel of channels) {
      const metric = metricMap.get(channel.key) || {
        ...channel,
        type: definition.type,
        groups: [],
      };
      if (!metric.groups.includes(group)) metric.groups.push(group);
      metricMap.set(channel.key, metric);
    }
  }
}

const catalog = [...metricMap.values()];
const groupNames = Object.keys(groups);

module.exports = { catalog, groupNames };