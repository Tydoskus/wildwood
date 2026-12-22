/** Players are white, so they never read as an enemy's stat colour: others a small outlined square, yourself an outlined diamond. */
export function drawOtherPlayerMarker(draw: CanvasRenderingContext2D, x: number, y: number, size = 1) {
  draw.fillStyle = "#101010"; draw.fillRect(x - 3 * size, y - 3 * size, 6 * size, 6 * size);
  draw.fillStyle = "#f4f1e8"; draw.fillRect(x - 2 * size, y - 2 * size, 4 * size, 4 * size);
}

export function drawSelfMarker(draw: CanvasRenderingContext2D, x: number, y: number, size = 1) {
  const diamond = (radius: number) => {
    draw.beginPath();
    draw.moveTo(x, y - radius); draw.lineTo(x + radius, y); draw.lineTo(x, y + radius); draw.lineTo(x - radius, y);
    draw.closePath(); draw.fill();
  };
  draw.fillStyle = "#101010"; diamond(6 * size);
  draw.fillStyle = "#ffffff"; diamond(4 * size);
}
