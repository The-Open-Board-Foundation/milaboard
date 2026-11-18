export const isPointInsideRect = ({ clientX, clientY }: any, rect: any) => (
  clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom
);

export const isPointerOverElement = (element: any, event: any) => Boolean(element) && isPointInsideRect(event, element.getBoundingClientRect());
