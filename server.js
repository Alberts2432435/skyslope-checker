const express = require('express');
const puppeteer = require('puppeteer');
require('dotenv').config();
const app = express();
const PORT = process.env.PORT || 3000;

// HTML page with clickable link
app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>SkySlope Scraper</title>
        <style>
            body { font-family: Arial; padding: 40px; text-align: center; }
            .btn {
                display: inline-block;
                padding: 15px 30px;
                background: #007bff;
                color: white;
                text-decoration: none;
                border-radius: 8px;
                font-size: 18px;
                margin: 20px;
            }
            .btn:hover { background: #0056b3; }
            #result { margin-top: 30px; padding: 20px; background: #f5f5f5; }
        </style>
    </head>
    <body>
        <h1>SkySlope Transaction Scraper</h1>
        <a href="/scrape" target="_blank" class="btn">Click to Run Scraper</a>
        <p>or use this direct link: <a href="/scrape">/scrape</a></p>
        <p>Results will appear in this window as plain text.</p>
    </body>
    </html>
  `);
});

// Scraper endpoint - click this link to run
app.get('/scrape', async (req, res) => {
    let browser = null;

    try {
        // Set content type immediately
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');

        // Send initial message
        res.write("Starting SkySlope scraper...\n");
        res.write("=======================\n\n");

        // Launch browser
        browser = await puppeteer.launch({
            headless: 'new',
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--window-size=1920,1080'
            ]
        });

        const page = await browser.newPage();

        // Step 1: Login
        res.write("1. Navigating to login page...\n");
        await page.goto('https://app.skyslope.com/LoginIntegrated.aspx', {
            waitUntil: 'networkidle0',
            timeout: 30000
        });
        await page.waitForTimeout(2000);

        res.write("2. Entering username...\n");
        const username = process.env.SKYSLOPE_USER;
        const password = process.env.SKYSLOPE_PASS;

        if (!username || !password) {
            throw new Error("Missing SKYSLOPE_USER or SKYSLOPE_PASS environment variables");
        }

        await page.type('input[name="username"]', username);
        await page.click('#idp-discovery-submit');
        await page.waitForTimeout(2000);

        res.write("3. Entering password...\n");
        await page.waitForSelector('input[name="password"]', { visible: true });
        await page.type('input[name="password"]', password);
        await page.click('input[value="Verify"]');
        await page.waitForTimeout(5000);

        // Step 2: Get transaction count
        res.write("4. Getting transaction count...\n");
        await page.waitForSelector('#LblClosedPosition', { visible: true });
        const tcountText = await page.$eval('#LblClosedPosition', el => el.textContent);
        const tcount = parseInt(tcountText);

        res.write(`\nTotal Transactions Found: ${tcount}\n`);

        if (tcount === 0) {
            res.write("\n✅ No transactions to process!\n");
            await browser.close();
            res.end();
            return;
        }

        // Step 3: Navigate to transactions page
        res.write("5. Navigating to transactions page...\n");
        await page.goto('https://app.skyslope.com/StatTransaction.aspx?statics=4&TransactionType=Qw==', {
            waitUntil: 'networkidle0',
            timeout: 30000
        });
        await page.waitForTimeout(2000);

        // Calculate pages
        const loops = Math.ceil(tcount / 10);
        let skyIds = [];
        res.write(`Processing ${loops} pages...\n\n`);

        // Step 4: Process each page
        for (let i = 1; i <= loops; i++) {
            res.write(`Processing page ${i}/${loops}...\n`);

            await page.waitForSelector('tr[onclick]', { visible: true });

            const rows = await page.$$('tr[onclick]');

            for (const row of rows) {
                const onclick = await page.evaluate(el => el.getAttribute('onclick'), row);
                if (onclick && onclick.includes('TransactionID=')) {
                    const start = onclick.indexOf('TransactionID=') + 'TransactionID='.length;
                    let end = onclick.indexOf('&', start);
                    if (end === -1) end = onclick.length;

                    const transactionId = onclick.substring(start, end);
                    skyIds.push(transactionId);
                }
            }

            // Click next button if not on last page
            if (i < loops) {
                try {
                    const nextBtn = await page.$('#ContentPlaceHolder1_gvManageTransacion_imgBtnNext');
                    if (nextBtn) {
                        await nextBtn.click();
                        await page.waitForTimeout(2000);
                        // Wait for new rows to load
                        await page.waitForFunction(
                            () => {
                                const rows = document.querySelectorAll('tr[onclick]');
                                return rows.length > 0;
                            },
                            { timeout: 5000 }
                        );
                    } else {
                        res.write("No next button found. Stopping.\n");
                        break;
                    }
                } catch (error) {
                    res.write(`Error clicking next: ${error.message}\n`);
                    break;
                }
            }
        }

        // Close browser
        await browser.close();
        browser = null;

        // Step 5: Display results
        res.write(`\n✅ Scraping completed successfully!\n\n`);
        res.write(`=================================\n`);
        res.write(`SUMMARY\n`);
        res.write(`=================================\n`);
        res.write(`Total Transactions: ${tcount}\n`);
        res.write(`IDs Extracted: ${skyIds.length}\n\n`);

        if (skyIds.length > 0) {
            res.write(`TRANSACTION IDs:\n`);
            res.write(`================\n`);
            skyIds.forEach((id, index) => {
                res.write(`${index + 1}. ${id}\n`);
            });
        }

        res.write(`\n✨ Process completed at: ${new Date().toLocaleString()}\n`);
        res.end();

    } catch (error) {
        // Clean up browser if it exists
        if (browser) {
            try {
                await browser.close();
            } catch (e) {
                console.error('Error closing browser:', e);
            }
        }

        console.error('Scraping error:', error);
        res.write(`\n❌ ERROR: ${error.message}\n`);
        res.write(`Stack: ${error.stack}\n`);
        res.end();
    }
});

// Start server
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
    console.log(`Click this link to run scraper: http://localhost:${PORT}/scrape`);
});