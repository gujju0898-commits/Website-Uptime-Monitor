# Website Uptime Monitor

A password-protected Render web service that checks one public website you own or are authorized to monitor, once every 60 seconds.

## Deploy with Render

1. Create a new GitHub repository.
2. Upload the contents of this project, keeping `public/index.html` inside the `public` folder.
3. In Render, choose **New → Blueprint** and connect the repository containing `render.yaml`.
4. Review and apply the Blueprint.
5. In Render, open the service's **Environment** page and copy the generated `ADMIN_PASSWORD`.
6. Open the service URL. When prompted by browser authentication, use username `admin` and the generated password.
7. Enter your website URL and click **Start monitoring**.

## Notes

- Node.js 18 or newer is required.
- The monitor performs one HTTP check per minute and does not simulate browser clicks or ad interactions.
- The included Render configuration uses the Starter plan so the service can remain running. Render plan prices and availability may change.
- Only monitor websites you own or have permission to monitor.
