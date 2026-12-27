---
id: admin-sign-ups
section: admin
title-user: Get your new account approved
title-admin: Sign-ups and approval
search: register, registration, self-registration, self-service, open registration, invite only, closed, join, awaiting activation, approve user, reject, deny, spam accounts, bots, cannot log in after registering, notification, notified
---

## user

**Your account is pending admin approval** means that an administrator has not activated your account yet. Tell them that you are waiting. Once they have activated it, sign in with your email and password.

You see the same message when an administrator has deactivated your account.

## admin

Admin › Server settings › Sign-ups › **Who can create an account**. The choice is saved at once, without a password.

- **Nobody** (a new installation starts with it): the **Create account** form on the sign-in page is greyed.
- **Anyone**: a person creates an account and is signed in.
- **Anyone, with approval**: the new account stays inactive until an administrator activates it.

**Approve or refuse a sign-up**

1. Open Admin › People and find the person. Check that this is a new sign-up: a deactivated account also shows "Inactive".
2. To approve, choose **Activate** in the person's row menu. No password is needed.

![Drew Example is marked Inactive and Activate is second in the open ⋯ menu.](img:admin-sign-ups-activate)

To refuse instead, choose **Delete person** in the same menu and confirm with your password.

### How it works

- The setting takes effect at once, without a restart. A change is the security entry `admin.signup_mode_changed`.
- An account that waits is inactive and has its password. It is in no group, so only Everyone's rules apply to it.
- Nothing tells administrators that someone waits: no bell item, no mail, no push. Look at People.
- People does not tell a waiting sign-up from a deactivated person. Both read "Inactive", and both are told "Your account is pending admin approval" when they sign in.
- The password has to meet Everyone's rule **Shortest password**, 12 characters by default.
- One network address can sign up at most 10 times an hour.
- [Add a person](help:admin-add-person) works whatever is chosen here.

### When it fails

- The person sees "New account signups are currently disabled. Contact an administrator if you need access.": the choice is **Nobody**.
- "Sign in failed" / "Your account is pending admin approval": activate the account under Admin › People.
- "Account created" / "Your account is pending admin approval. You will be able to sign in once an administrator activates your account.": no error. The notice shows for 8 seconds and the form empties.
