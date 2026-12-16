import z from 'zod';

const EnvUrisSchema = z
    .union([
        z.string().transform((str) =>
            str
                .split(/[,\n]/)
                .map((url) => url.trim())
                .filter((url) => url.length > 0),
        ),
        z.array(z.string()),
    ])
    .pipe(z.array(z.url()));

export const JwksKeySpecSchema = z.enum([
    'ES256:P-256',
    'ES384:P-384',
    'ES512:P-521',
    'ES256K:secp256k1',
    'EdDSA:Ed25519',
    'EdDSA:Ed448',
]);
export type JwksKeySpec = z.infer<typeof JwksKeySpecSchema>;

export const EnvSchema = z.object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().default(3000),
    ISSUER: z.url(),
    CLIENT_ID: z.string(),
    CLIENT_SECRET: z.string(),
    REDIRECT_URIS: EnvUrisSchema.pipe(z.array(z.url()).min(1)),
    POST_LOGOUT_REDIRECT_URIS: EnvUrisSchema.default([]),
    INITIAL_USERS_FILE: z.string().default('./store/users.json'),
    USER_MANAGEMENT_ENABLED: z.stringbool().default(true),
    JWKS_EXTRA_KEYS: z
        .string()
        .default('')
        .transform((value) =>
            value.trim() ? value.split(/[,\n]/).map((entry) => entry.trim()) : [],
        )
        .pipe(z.array(JwksKeySpecSchema)),
    ACCESS_TOKEN_TTL: z.coerce.number().int().positive().optional(),
    ID_TOKEN_TTL: z.coerce.number().int().positive().optional(),
    REFRESH_TOKEN_TTL: z.coerce.number().int().positive().optional(),
});
export type Env = z.infer<typeof EnvSchema>;

export const ClientConfigSchema = z.strictObject({
    client_id: z
        .string()
        .min(1)
        .refine((value) => value.trim().length > 0),
    client_secret: z.string().min(1),
    redirect_uris: z.array(z.url()).min(1),
    post_logout_redirect_uris: z.array(z.url()).optional(),
});
export type ClientConfig = z.infer<typeof ClientConfigSchema>;

export const ClientUpdateSchema = ClientConfigSchema.partial().refine(
    (client) => Object.keys(client).length > 0,
);

export const UserProfileSchema = z.object({
    firstName: z.string(),
    lastName: z.string(),
    username: z.string(),
    email: z.string(),
    roles: z.array(z.string()),
    password: z.string(),
    customClaim: z.union([z.array(z.string()), z.string(), z.boolean()]).optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const InitialUserProfilesSchema = z.array(UserProfileSchema.extend({ sub: z.string() }));

export const LoginSchema = z.object({
    login: z.string().min(1, 'Login is required'),
    password: z.string().min(1, 'Password is required'),
});
