// NinthFile pieces. All shapes are drawn in a 64-unit square, facing left.
const silhouettes = {
  pawn: 'M20 50 Q27 44 27 34 C13 25 23 12 32 12 C41 12 51 25 37 34 Q37 44 44 50Z',
  rook: 'M17 50 L21 43 V28 L14 23 V10 H22 V17 H28 V10 H36 V17 H42 V10 H50 V23 L43 28 V43 L47 50Z',
  knight: 'M16 50 Q17 42 30 33 L28 29 L16 36 L9 30 L20 16 L19 7 L29 12 Q51 12 51 50Z',
  bishop: 'M18 50 Q26 44 25 38 C9 26 28 15 32 8 C36 15 55 26 39 38 Q38 44 46 50Z',
  queen: 'M17 50 L17 40 L9 17 L22 29 L21 12 L29 26 L32 7 L36 26 L43 12 L42 29 L55 17 L47 40 L47 50Z',
  king: 'M18 50 V41 C18 34 4 25 15 19 Q23 15 32 26 Q41 15 49 19 C60 25 46 34 46 41 V50Z',
}
const details = {
  pawn: 'M26 35 H38',
  rook: 'M21 28 H43 M21 43 H43',
  knight: 'M35 25 Q39 31 35 36 L26 45 M23 21 L25 20',
  bishop: 'M23 38 H41 M41 19 L31 29',
  queen: 'M17 40 H47 M19 45 H45',
  king: 'M32 26 V35 M18 41 H46',
}
function chessPiece(kind) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox','0 0 64 64')
  svg.setAttribute('aria-hidden','true')
  function path(d, cls) {
    const shape = document.createElementNS(svg.namespaceURI,'path')
    shape.setAttribute('d',d)
    shape.setAttribute('class',cls)
    svg.append(shape)
  }
  if(kind==='king') path('M32 5 V24 M26 11 H38','cross')
  path(silhouettes[kind],'body')
  path('M16 50 H48 Q53 50 54 57 H10 Q11 50 16 50Z','base')
  path(details[kind],'detail')
  return svg
}
