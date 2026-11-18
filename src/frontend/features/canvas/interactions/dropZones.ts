export const isPointInsideRect = ({ clientX, clientY }, rect) => (
  clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
);

export const isPointerOverElement = (element, event) => Boolean(element) && isPointInsideRect(event, element.getBoundingClientRect());
