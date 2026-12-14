import { type Configuration, interactionPolicy } from 'oidc-provider';

import { findAccount } from './accounts';
import { env } from './env';

const policy = interactionPolicy.base();
const selectAccount = new interactionPolicy.Prompt({
    name: 'select_account',
    requestable: true,
});
selectAccount.checks.add(
    new interactionPolicy.Check(
        'select_account_prompt',
        'Select Account prompt was not resolved',
        '',
        (ctx) => {
            const { oidc } = ctx;

            if (oidc.prompts.has('select_account') && oidc.promptPending('select_account')) {
                return true;
            }

            return false;
        },
    ),
);
policy.add(selectAccount, 1);

export const config: Configuration = {
    ...(env.ACCESS_TOKEN_TTL === undefined &&
    env.ID_TOKEN_TTL === undefined &&
    env.REFRESH_TOKEN_TTL === undefined
        ? {}
        : {
              ttl: {
                  ...(env.ACCESS_TOKEN_TTL === undefined
                      ? {}
                      : { AccessToken: env.ACCESS_TOKEN_TTL }),
                  ...(env.ID_TOKEN_TTL === undefined ? {} : { IdToken: env.ID_TOKEN_TTL }),
                  ...(env.REFRESH_TOKEN_TTL === undefined
                      ? {}
                      : { RefreshToken: env.REFRESH_TOKEN_TTL }),
              },
          }),
    cookies: {
        keys: ['random_cookie_key'],
    },
    claims: {
        openid: ['sub'],
        email: ['email'],
        profile: ['firstName', 'lastName', 'email', 'username', 'roles', 'customClaim'],
    },
    scopes: ['openid', 'email', 'profile'],
    features: {
        devInteractions: { enabled: false },
        deviceFlow: { enabled: false },
        revocation: { enabled: true },
        rpInitiatedLogout: { enabled: true },
        backchannelLogout: { enabled: false },
    },
    conformIdTokenClaims: false,
    interactions: {
        policy,
    },
    async loadExistingGrant(ctx) {
        const grantId =
            ctx.oidc.result?.consent?.grantId ||
            ctx.oidc.session?.grantIdFor(ctx.oidc.client?.clientId || '');

        if (grantId) {
            const grant = await ctx.oidc.provider.Grant.find(grantId);

            if (
                ctx.oidc.account &&
                grant?.exp &&
                ctx.oidc?.session?.exp &&
                grant.exp < ctx.oidc?.session?.exp
            ) {
                grant.exp = ctx.oidc.session.exp;

                await grant.save();
            }

            return grant;
        }

        const grant = new ctx.oidc.provider.Grant({
            clientId: ctx.oidc.client?.clientId,
            accountId: ctx.oidc.session?.accountId,
        });

        grant.addOIDCScope('openid email profile');
        await grant.save();
        return grant;
    },
    findAccount: (_ctx, id) => {
        const result = findAccount(id);
        return result.isOk() ? result.value : undefined;
    },
};
