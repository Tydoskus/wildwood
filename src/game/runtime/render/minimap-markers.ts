/** Players are white, so they never read as an enemy's stat colour: others a small outlined square, yourself an outlined diamond. */
export function drawOtherPlayerMarker(draw: CanvasRenderingContext2D, x: number, y: number) {
  draw.fillStyle = "#101010"; draw.fillRect(x - 3, y - 3, 6, 6);
  draw.fillStyle = "#f4f1e8"; draw.fillRect(x - 2, y - 2, 4, 4);
}

export function drawSelfMarker(draw: CanvasRenderingContext2D, x: number, y: number) {
  const diamond = (radius: number) => {
    draw.beginPath();
    draw.moveTo(x, y - radius); draw.lineTo(x + radius, y); draw.lineTo(x, y + radius); draw.lineTo(x - radius, y);
    draw.closePath(); draw.fill();
  };
  draw.fillStyle = "#101010"; diamond(6);
  draw.fillStyle = "#ffffff"; diamond(4);
}
