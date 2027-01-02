'use strict';
// Coordinates use ORS [longitude, latitude]. Omit a pin if we only know the town.
// Walking distances and time allowances cover the outing, not a single ascent.
const hikeCatalogue = [
  {
    id:'kaiwara', name:'Kaiwara Betta', area:'Chikkaballapur', km:4, min:180,
    level:'Easy', scenery:['Fort','Forest'], access:'Permit', solitude:'Unknown',
    pin:[77.9980025,13.3581859], stop:'Tapovana arch parking',
    note:'Forest patches give way to an exposed, windy ridge. Check the booked entrance.',
    guide:'kaiwara-betta-trek', map:'UPRUrPc2XMXXdEoj6WbtV1sg'
  },
  {
    id:'bidara', name:'Bidirukatte', area:'Ramanagara', km:3.4, min:240,
    level:'Easy', scenery:['Lake','Rock'], access:'Permit', solitude:'Quieter',
    stop:'Forest entrance by the lake', start:'hC4YXmNxkuornBtf7',
    note:'Watch for birds by the water. The steep rock section comes early. Distance excludes the optional second hill.',
    guide:'bidirukatte-trek', map:'wQaGhOrwm7T655w4OUc7753k'
  },
  {
    id:'makali', name:'Makalidurga', area:'Bengaluru Rural', km:2.8, min:300,
    level:'Moderate', scenery:['Fort','Lake','Rock'], access:'Permit', solitude:'Unknown',
    pin:[77.5043889,13.4259722], stop:'Muthurayaswamy Temple parking',
    note:'Start at the temple parking area. Stay off the railway tracks. Allow time for the rocky descent.',
    guide:'makalidurga-trek', map:'7t4BfhWXzVh3Ww5GDRsHv0S7'
  },
  {
    id:'aiyur', name:'Aiyur – Sami Lake', area:'Krishnagiri · Tamil Nadu', km:7, min:180,
    level:'Easy', scenery:['Lake','Forest'], access:'Booking', solitude:'Unknown',
    stop:'Aiyur Ecotourism Centre',
    note:'Look for bamboo along this forest walk. Confirm availability, meeting point and return transport from the lake with Trek Tamil Nadu. Add any transfer time below.',
    url:'https://trektamilnadu.com/pdf/pamphlet.pdf#page=17', permit:'https://trektamilnadu.com/public/contact'
  },
  {
    id:'skanda', name:'Skandagiri', area:'Chikkaballapur', km:5.6, min:300,
    level:'Moderate', scenery:['Fort','Rock'], access:'Permit', solitude:'Popular',
    pin:[77.691309,13.4240641], stop:'Papagni Matha vicinity',
    note:'Follow your assigned entry slot. Confirm parking and the forest checkpoint near the base.',
    guide:'skandagiri-trek', map:'kUttLNEkXs6HCVzSMSYDfAKD'
  },
  {
    id:'narayana', name:'Narayanagiri', area:'Jalamangala · Ramanagara', km:3, min:150,
    level:'Easy', scenery:['Temple','Lake'], access:'Check locally', solitude:'Unknown',
    stop:'Jalamangala trail start', start:'6vMx9ttZ4AD7D9jM9',
    note:'The last kilometre of road has rough bends. Confirm parking below the steps and ask about access before leaving.',
    guide:'narayana-giri-bangalore', map:'XPIajW0boa0uhAdsdPvfleLN'
  },
  {
    id:'hulukudi', name:'Hulukudi Betta', area:'Bengaluru Rural', km:3, min:180,
    level:'Easy', scenery:['Temple','Fort'], access:'Permit', solitude:'Unknown',
    stop:'Sakkaregollahalli trek start', start:'EM32H42wCCEzR4KR9',
    note:'Stone steps pass temple ruins and a pond. Allow extra time for the rockier upper stretch.',
    guide:'hulukudi-betta-trek', map:'psuTATPY1LhgaIqvkCV5HxJ6'
  },
  {
    id:'savana', name:'Savandurga', area:'Ramanagara', km:4, min:330,
    level:'Moderate', scenery:['Rock','Temple'], access:'Permit', solitude:'Popular',
    pin:[77.2982132,12.9161534], stop:'Lakshmi Narasimhaswamy Temple vicinity',
    note:'The exposed granite descent is steep. Avoid wet rock and confirm the checkpoint by the temple.',
    guide:'savandurga-trek', map:'8jAHWSkJOIuqByVchlKMpsBw'
  }
];
