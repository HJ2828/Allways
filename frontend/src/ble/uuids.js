export const SERVICE_UUID = '4c470001-0000-4000-8000-494e534f4c45';
export const DATA_UUID = '4c470002-0000-4000-8000-494e534f4c45';
export const STATUS_UUID = '4c470003-0000-4000-8000-494e534f4c45';

export const DEVICE_NAMES = Object.freeze({
  left: ['INSOLE-L', 'CLIP-L'],
  right: ['INSOLE-R', 'CLIP-R'],
});

export const DEVICE_FORMATS = Object.freeze({
  standard: Object.freeze([0x01, 0x02, 0x04]),
  clip: Object.freeze([0x11, 0x12, 0x14]),
});
