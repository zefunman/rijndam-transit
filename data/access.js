// Step-free stations, from the wheelchair symbol on the Rijndam network map.
// "Barrierevrije toegang tot de halte": step-free access to the stop.
// Park and Ride stations, from the P+R symbol on the same map.
// Spot counts and weekday fees follow the station: city and airport lots cost more than outer stops.
// Transferium Rijndijk is a highway median station, so its lot is small.
window.RT_ACCESS = {
  stepFree: ["GVD", "BSL", "BGT", "CGL", "DBL", "DAW", "DNA", "EKL", "ESS", "GRM", "GNH", "GGH", "HLP", "RJP", "HDL", "KW", "LMB", "LSB", "LD", "MDW", "MNM", "MZB", "NOP", "NVT", "OBL", "PNB", "PHP", "RBP", "MGS", "RDB", "RZH", "STH", "STP", "BLK", "SBV", "STW", "STS", "SVP", "VDL", "VML", "WW"],
  parkAndRide: {
    TRD: { spots: 100, peak: 9, offPeak: 3 },
    MLW: { spots: 560, peak: 9, offPeak: 3 },
    NVT: { spots: 480, peak: 9, offPeak: 3 },
    RCS: { spots: 400, peak: 16, offPeak: 5 },
    RDA: { spots: 350, peak: 16, offPeak: 5 },
    SBV: { spots: 320, peak: 12, offPeak: 4 },
    KTP: { spots: 250, peak: 12, offPeak: 4 },
    BLK: { spots: 220, peak: 12, offPeak: 4 },
    RZH: { spots: 180, peak: 10, offPeak: 3 },
    DNA: { spots: 150, peak: 9, offPeak: 3 },
    LMB: { spots: 120, peak: 9, offPeak: 3 },
  },
};
