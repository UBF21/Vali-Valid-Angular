import { object, string, number, boolean, array, file, image, type ObjectSchema } from 'vali-valid';

export function makeGhostSchema() {
  return object({
    firstName: string().min(1),
    lastName: string().min(1),
    email: string().email(),
    department: string().default('engineering'),
    country: string(),
    state: string().when('country', { is: 'US', then: string().min(1, 'State required for US') }),
    manager: object({ name: string().min(1), email: string().email() }),
    certifications: array(string()),
    emergencyContacts: array(object({ name: string().min(1), phone: string().min(1) })),
    agreedToPolicy: boolean(),
    resume: file().maxSize(5_000_000),
    avatar: image().minDimensions(1, 1),
    notes: string(),
  });
}

type GhostForm = ReturnType<typeof makeGhostSchema>['_output'];

export function makeGhostInitial(overrides: Partial<GhostForm> = {}): Partial<GhostForm> {
  return {
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    country: 'US',
    state: 'CA',
    manager: { name: 'Boss', email: 'boss@example.com' },
    certifications: ['AWS'],
    emergencyContacts: [{ name: 'Partner', phone: '+10000000000' }],
    agreedToPolicy: true,
    notes: '',
    ...overrides,
  };
}
