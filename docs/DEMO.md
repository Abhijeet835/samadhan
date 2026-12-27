# Manual preview checks

Start the loopback preview in the [README](../README.md). Use separate browser profiles or sign out between roles. Use the password `Demo@12345` with the preview accounts below. These actions only create temporary data.

## Report through review

1. Sign in as `consumer@samadhan.local` and open [Report an issue](http://127.0.0.1:5173/report). Enter “Pothole at the public library crossing” and “A pothole near the public library has blocked traffic since yesterday.” Choose **Suggest details** and **Use suggestions**. Check **Broken roads** and small importance.
2. Enter latitude `12.92762`, longitude `77.58407`, Karnataka, Bengaluru and “Public library crossing”. Publish. Copy the issue URL. It should show one supporter and no payment prompt.
3. As `demo.neighbour1@samadhan.local`, repeat the same report. Select **Support the existing report**. It should open the first URL with two supporters.
4. As `demo.neighbour2@samadhan.local`, open that URL and support once. Refresh. The target should be reached, with three supporters and no second vote.
5. As `demo.admin@samadhan.local`, open [Admin issues](http://127.0.0.1:5173/admin/issues), select the report and choose **Prepare brief**. Check that review is pending. Choose **Acknowledged**, enter a review note and save the status.
6. Inspect **Dispatch** and **Social** for the report. The sample email and five automated destinations should display **Preview only**. WhatsApp stays a draft. No messages leave the server.

## Book a provider

1. As the resident, find [Ramesh Auto](http://127.0.0.1:5173/local?q=Ramesh%20Auto). Choose **Book a visit**, an available time and the address “Library Gate B, Main Road”. Submit and check the pending booking in **My activity**.
2. Sign in as `provider@samadhan.local` and open the [provider dashboard](http://127.0.0.1:5173/local/dashboard). The address is hidden until you accept. **Start work** stays disabled until the booked time.
3. Return as the resident, refresh **My activity**, check the accepted booking and cancel. The slot should be available again.
4. Switch to Hindi on a phone, open the issue map, filter by category and try the service directory. Visit a protected page while signed out and confirm login returns to that page.

The isolated browser suite also registers a provider, tests approval and pausing, and checks department routing by city and category. Run `npm run test:browser` from `client`.
