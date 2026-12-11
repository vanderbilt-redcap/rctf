//#############################################################################
//# Commands       A B C D E F G H I J K L M N O P Q R S T U V W X Y Z        #
//#############################################################################

Cypress.Commands.add('enable_surveys', (instrument_name) => {
    cy.get('table[id=table-forms_surveys]').within(() => {
        cy.get('tr').contains(instrument_name).parents('tr').find(':button').contains('Enable').click()
    })

    cy.get(`:button:contains("Save Changes"):visible:first`).click()

    cy.get('html').should('contain', 'Your survey settings were successfully saved!')
})

Cypress.Commands.add('open_survey_in_same_tab', (element, same_tab = true, logout = false) => {
    //Set the Pre Survey URL so we can return to the page we were on later
    cy.url().then((existing_url) => {
        window.redcap_url_pre_survey = existing_url
    })

    //Stub the surveyOpen method to prevent from opening new window
    cy.window().then((win) => {

        if(same_tab){
            cy.stub(win, 'surveyOpen').callsFake((url, target) => {
                window.survey_url = url
                cy.visit(url)
            })
        } else {
            //This allows us to simulate behavior of a survey being opened in a new tab
            //We basically only have one use case for this: ensuring the "Leave this page while survey is in session" alert shows up
            cy.stub(win, 'surveyOpen').callsFake((url, target) => {

                //This will allow us to temporarily target the iframe as primary baseElement
                //This is especially important if we want to interact with the survey onscreen!
                window.elementChoices[''] = 'iframe'

                const viewportWidth = win.innerWidth || win.document.documentElement.clientWidth;
                const viewportHeight = win.innerHeight || win.document.documentElement.clientHeight;

                win.document.body.style = "display: block; margin:0; padding: 0;"

                const surveyWindow = win.document.createElement('iframe');
                surveyWindow.id = 'SURVEY_SIMULATED_NEW_TAB';
                surveyWindow.style.width = viewportWidth + 'px';
                surveyWindow.style.height = viewportHeight + 'px';
                surveyWindow.style.zIndex = '100000'
                surveyWindow.style.top = '0'
                surveyWindow.style.left = '0'
                surveyWindow.style.position = 'absolute'
                surveyWindow.src = url;

                win.document.body.appendChild(surveyWindow)
            })
        }
    })

    if(logout){
        //This removes the logout portion of the click event
        cy.wrap(element).invoke('attr', 'onclick')
            .then((onclickValue) => {
                const modifiedOnclick = onclickValue.replace("window.location.href=window.location.href+'&logout=1'", '');
                cy.wrap(element).invoke('attr', 'onclick', modifiedOnclick);
            }).click()

        //This will log us out instead
        cy.clearCookies()

    }
})

/**
 * @module Misc
 * @author Mark McEver <mark.mcever@vumc.org>
 * @param {string} value - The value expected to be in use.
 * @param {string} setting - The setting we're considering.
 * @description Verify that a survey page is displayed according to the specified survey setting value.
 */
Given("I verify that the survey is displayed according to the {string} value of the {string} setting", (value, setting) => {
    const actionsBySetting = {
        'Width of survey on page': (value) => {
            value = {
                'Fixed width (default)': '800px',
                '60% width of page': '60%',
            }[value]

            expect(Cypress.$('#pagecontainer').css('max-width')).to.equal(value)
        },
        'Use enhanced radio buttons and checkboxes?': (value) => {
            const enhancedExpected = {
                'Standard radios and checkboxes': false,
                'Enhanced radios and checkboxes': true,
            }[value]

            expect(Cypress.$('.enhancedchoice').length > 0).to.equal(enhancedExpected)
        },
        'Size of survey text': (value) => {
            const size = {
                'Very large': 17,
                'Large': 14,
                'Normal': 12,
            }[value]

            expect(Cypress.$('#surveyinstructions').css('font-size')).to.equal(size + 'px')
        },
        'Font of survey text': (value) => {
            const firstFont = Cypress.$('#pagecontainer').css('font-family').split(',')[0].trim().replace(/^["']|["']$/g, '')
            expect(firstFont).to.equal(value)
        },
        'Survey theme': (value) => {
            const query = `SELECT theme_bg_page FROM redcap_surveys_themes WHERE theme_name = '${value}'`
            cy.mysql_query(query).then(hex => {
                if(hex === ''){
                    // The theme setting is the default, which doesn't have a DB entry.
                    hex = '333333'
                }

                const hexDigits = hex.trim().replace('#', '')
                const expectedBgColor = `rgb(${parseInt(hexDigits.slice(0, 2), 16)}, ${parseInt(hexDigits.slice(2, 4), 16)}, ${parseInt(hexDigits.slice(4, 6), 16)})`
                expect(Cypress.$('body').css('background-color')).to.equal(expectedBgColor)
            })
        }
    }

    const action = actionsBySetting[setting]
    if(!action){
        throw new Error('This step does not currently support the specified setting: ' + setting)
    }

    action(value)
})

/**
 * @module Misc
 * @author Mark McEver <mark.mcever@vumc.org>
 * @description Verifies that the most recently uploaded edoc is the logo displayed on the current page
 */
Given("I verify that the logo I just uploaded is displayed", () => {
    cy.task('findMostRecentFile', {dirPath: rctf.STORAGE_DIRECTORY_LOCATIONS['local storage path']}).then(latestFilePath => {
        cy.get('img#survey_logo').then($img => {
            cy.request({
                url: $img[0].src,
                encoding: 'binary'
            }).then(response => {
                expect(response.status).to.equal(200)
                cy.readFile(latestFilePath, 'binary').then(fileContent => {
                    expect(response.body).to.equal(fileContent)
                })
            })
        })
    })
})
