// We use require() syntax so that this script works with both cypress and get-step-usage.sh
const { mimeWordsDecode } = require('emailjs-mime-codec')

// Define rctf everywhere on the browser side of things
globalThis.rctf = require('./rctf.mjs').rctf
Object.assign(rctf, {
    /**
     * We defined browser-side rctf functions here rather than inside rctf.mjs
     * because rctf.mjs must also work in the Gherkin Step Builder (a very different context).
     */

    validateCurrentSpecFilename: () => {
        const path = Cypress.spec.absolute
        if(path.includes('/redcap_rsvc/')){
            const filename = path.split('/').at(-1)
            const error = rctf.getSpecFilenameError(filename)
            if(error){
                throw new Error('Unexpected feature filename format: ' + error)
            }
        }
        
        const partsAfterModulesDir = Cypress.spec.absolute.split('/redcap_source/modules/')
        if(partsAfterModulesDir.length > 1){
            const parts = partsAfterModulesDir[1].split('/')
            parts.shift() // Ignore the EM dir name
            const automatedTestsDirName = parts.shift()
            if(automatedTestsDirName === 'automated-tests'){
                throw new Error('Please rename your "automated-tests" directory to "automated_tests" (with an underscore instead of a dash). We changed this naming convention to be match Cypress conventions like the "step_definitions" directory.')
            }
        }
    },
    getSpecFilenameError: (filename) => {
        const mainParts = filename.split(' - ')
        if(mainParts.length < 2){
            return 'Did not find the expected "FRS ID - DESCRIPTION.feature" format.'
        }

        const frsIdMatch = mainParts[0].match(/^[A-C]\.\d+\.\d+\.(\d+)\./);
        if (!frsIdMatch) {
            console.log(2)
            return 'The FRS ID is not formatted correctly.'
        }

        if(mainParts[1].split('.')[0].length === 0){
            console.log(3)
            return 'The description is missing after " - ".'
        }

        const lastFrsIdPart = frsIdMatch[1]
        const lastFrsIdPartWithExpectedPadding = String(parseInt(lastFrsIdPart)).padStart(4, '0')
        if(lastFrsIdPart !== lastFrsIdPartWithExpectedPadding){
            console.log(4, lastFrsIdPart, lastFrsIdPartWithExpectedPadding)
            return 'The last portion of the FRS ID is not zero padded as expected.'
        }

        return null
    },
    login: (username) => {
        return cy.set_user_type(username).then(() => {
            /**
             * We used to use cy.fetch_login() here, but it started failing on some CDIS tests (e.g. C.3.31.2200)
             * because that command somehow corrupts the session causes it to invalidate when "Standalone Launch" is clicked.
             * The test began working fine after we changed this to simply interact like actual users would.
             */
            cy.getLabeledElement('input', 'Username').type(window.user_info.get_current_user())
            cy.getLabeledElement('input', 'Password').type(window.user_info.get_current_pass())
            cy.getLabeledElement('button', 'Log In').click()
        })
    },
    normalizeString: (s) => {
        if(s === undefined){
            return undefined
        }

        // Replace '&nbsp;' so that normal spaces in steps will match that character
        return s.trim().replaceAll('\u00a0', ' ')
    },
    getNormalizedTextContent: (node) => {
        let text
        if(node.constructor.name === 'Text'){
            // This is a text node, as opposed to an actual HTML element
            text = node.textContent // Ignore this line when verifying textContext usage
        }
        else{
            text = node.innerText
        }

        return rctf.normalizeString(text)
    },
    getLatestEmail: () => {
        return cy.retryUntilTimeout(() => {
            return cy.request('http://localhost:8025/api/v1/messages').then(response => {
                // Make null the default return value & override any previous subject
                cy.wrap(null)

                const messages = response.body 
                if(messages.length === 0){
                    // Maybe it hasn't come through yet.  Return to retry.
                    return
                }
    
                const lastMessage = messages[0].Content
    
                // It seems like mailhog's API would decode the subject for us, but it doesn't.
                lastMessage.Headers.Subject[0] = mimeWordsDecode(lastMessage.Headers.Subject[0])
    
                const timeSinceSent = Date.now() - new Date(lastMessage.Headers.Date)
                if(timeSinceSent > 10000){
                    // Ignore any old emails
                    return
                }
    
                cy.wrap(lastMessage)
            })
        })
    },
    hasRowProportions: (element) => {
        return (element.offsetWidth / element.offsetHeight) >= 2
    },
    getContainingTextSelector: (text) => {
        const escapedText = JSON.stringify(text) // Should probably add .replaceAll('\\n', '\n')
        let containsText = escapedText
        if(text === 'Log out+ Open survey'){
            /**
             * Special case for B.3.15.0400 & C.3.30.0800.
             * Mark first tried solving this generically by switching from the :contains() selector to $('*').filter()
             * with a filter function based on innerText (:contains() is based on raw HTML via textContent).
             * It was about 33% slower on B.3.15.0400 though, so he abandoned that approach (stashed it just in case).
             */
            containsText = 'Log out+\n\t\t\t\t\t\t\t\n\t\t\t\t\t\t\tOpen survey'
        }

        return [
            `input[placeholder=${escapedText}]:visible`,
            `textarea[placeholder=${escapedText}]:visible`,
            // We don't specify ':visible' here like the others so that unselected select options are matched (e.g. C.3.30.0700.)
            `:contains(${containsText})`,
            `[title*=${escapedText}]:visible`,
            `[data-bs-original-title*=${escapedText}]:visible`,
            `[data-tooltip*=${escapedText}]:visible`,
            `input[type=button][value*=${escapedText}]:visible`,
            `input[type=submit][value*=${escapedText}]:visible`,
        ].join(', ')
    }
})

if (
    typeof Cypress !== 'undefined' // Don't load coverage if running get-step-usage.sh 
    &&
    Cypress.expose('codeCoverage')
) {
    try{
        require('@cypress/code-coverage/support')
    }
    catch(error){
        /**
         * The esbuild bundler will execute the above require call statically
         * without actually evaluating the if statement to see if it needs to
         * be loaded. So we catch the error when it is thrown.
         * This occurs during redcap_cypress' "npx cypress run" command.
         */
        console.log('Skipping require of @cypress/code-coverage/support')
    }
}

// Check to see if Given is defined. We may be calling get-step-usage.sh which uses an alternate definition.
if(!globalThis.Given){
    const { Given, defineParameterType } = require('@badeball/cypress-cucumber-preprocessor')

    globalThis.Given = (pattern, action) => {
        Given(pattern, function (...args) {
            const lastParam = action
                .toString()
                .split('{')[0]
                .split('(')[1]
                .split(')')[0]
                .split(',').at(-1)
                .trim()

            if (
                args.at(-1)?.constructor.name === '_DataTable'
                &&
                lastParam !== 'dataTable'
            ){
                /**
                 * We throw an error here because this table will be ignored if we don't.
                 * When this happens, there's a good chance the gherkin writer forgot the following line above the table:
                 *  I should see a table header and rows containing the following values in a table:
                 */
                throw new Error(`A table of data was specified for a step that does not support it.`)
            }

            action(...args)
        })
    }

    globalThis.defineParameterType = defineParameterType
    
    globalThis.compareVersions = require('compare-versions')

    require('@4tw/cypress-drag-drop')
    require('@foreachbe/cypress-tinymce')
}

function intercept_vanderbilt_requests(){
    //The following prevents constant requests to Vanderbilt since we're just testing
    cy.intercept({ method: 'GET', url: 'https://redcap.vanderbilt.edu/consortium/collect_stats.php?*'}, []).as('Collect Stats')
    cy.intercept({ method: 'GET', url: '*/consortium/collect_stats.php?*'}, []).as('Stats')
    cy.intercept({ method: 'GET', url: '*/ControlCenter/check_server_ping.php'}, []).as('Ping')
    cy.intercept({ method: 'GET', url: '*/ControlCenter/report_site_stats.php'}, []).as('Control Center Stats')
    cy.intercept({ method: 'GET', url: '*/redcap_v' + Cypress.exposeRCTF('redcap_version') + '/**'}).as('interceptedRequest').then(() => {
        window.registeredAlias = true // this is useful to know whether we can actually call a cy.wait
    })
}

function check_feature_filename_format(){
    /**
     * We check filenames here to ensure any inconsistencies are caught
     * before analysts' initial commit for each feature file,
     * since they often at least attempt to run them in Cypress.
     */

    // Only check redcap_rsvc files, as other institutions might use other formats
    if(!Cypress.spec.relative.startsWith('redcap_rsvc')){
        return
    }

    const parts = Cypress.spec.name.split('.')
    if(!['A', 'B', 'C'].includes(parts[0])){
        // We currently only check filesnames for features we run on automation.
        return
    }

    if(!(
        parts[0].length === 1 &&
        parseInt(parts[1]) == parts[1] &&
        parseInt(parts[2]) == parts[2] &&
        parseInt(parts[3]) == parts[3] &&
        parts[3].length === 4 &&
        parts[4].startsWith(' - ')
    )){
        throw 'Feature filenames must match the following general format: A.#.#.####. - Short description.feature'
    }
    
    if(parts[4].includes('(')){
        throw 'Feature filenames must not contain parenthesis since cloud.cypress.io does not support them'
    }
}

function set_user_info(){
    cy.env(['users']).then(limitedEnv => {
        cy.set_user_info(limitedEnv.users)
    })
}

function reset_database(){
    cy.base_db_seed()
}

function load_core_step_definitions (){
    require('./step_definitions/index')
}

function load_core_commands(){
    require('./commands/index')
}

function set_timezone(){
    cy.php_time_zone()
}

function load_support_files(){
    require('./support/index')
}


function rctf_initialize(env) {
    rctf.validateCurrentSpecFilename()

    preprocessor = require('@badeball/cypress-cucumber-preprocessor')

    const { BeforeStep } = preprocessor

    let hadAnyFailure = false
    Cypress.on('fail', (error) => {
        hadAnyFailure = true
        throw error
    })

    let stepCount = 0
    BeforeStep(() => {
        stepCount++
    })

    let lastFailingFeature

    load_support_files()
    load_core_commands()
    load_core_step_definitions()

    //This is where we initialize the stuff we need in a basic install
    before(() => {
        /**
         * The cypress.env.json file is uncommitted in redcap_cypress.
         * This adds complication for transitioning existing developers to Cypress's new cy.env() & Cypress.expose()
         * features that replace Cypress.env().  We create our own expose method as a compromise
         * that is a step closer to Cypress' new syntax, without requiring us to transition all existing developers
         * and their configuration files.
         */
        Cypress.exposeRCTF = (key) => {
            return env[key]
        }

        check_feature_filename_format()
        load_support_files()
        set_user_info()
        intercept_vanderbilt_requests()
        set_timezone()
        reset_database()
        
        /**
         * We must store multiple alerts for cases where multiple appear at once like B.4.9.0100.
         * We use an object rather than an array so that we can use keys to avoid duplicates without
         * the need for something like 'lastAlert.includes(str)' for arrays, which can be expensive
         * since a dozen or so duplicate listeners are registered in some cases due to a quirk of Cypress.
         * The "duplicate listeners" comment above is outdated, but we'll leave it for now in case we
         * switch back to that implementation.
         */
        window.lastAlert = {}
    })

    const shouldShowAlerts = () => {
        /**
         * Cypress normally detects & suppress alerts during automated testing,
         * but developers sometimes want to interact with the page normally
         * if a test is paused or finished.  This functionality allows alerts in those cases.
         */
        return window.shouldShowAlerts
    }

    const rctfAlert = (str) => {
       console.log('detected alert', str)

        if(shouldShowAlerts()){
            alert(str)
        }
        else{
            window.lastAlert[str] = Date.now()
        }
    }

    const rctfConfirm = (str) => {
        console.log('detected confirm', str)

        if(shouldShowAlerts()){
            return confirm(str)
        }
        else{
            window.lastAlert[str] = Date.now()
        }

        if(window.rctfCancelNextConfirm){
            window.rctfCancelNextConfirm = false
            return false
        }

        return true
    }

    const registerEventListeners = () => {
        /**
         * There's a bug in cypress that prevents cy.on('window:alert') or Cypress.on('window:alert')
         * from working consisently in all cases (e.g. C.3.30.0800.,  C.3.24.0305).
         * To ensure all alert & confirm calls are caught, we also manually override those functions on the window.
         * 
         * The following steps are helpful when troubleshooting alerts:
            Given I login to REDCap with the user "Test_Admin"
            And I click on the link labeled "Control Center"
            And I click on the link labeled "Database Query Tool"
            And I click on the button labeled "Custom query options"
            And I click on the link labeled "Import custom queries"
            And I click on the button labeled "Upload"
            And I should see an alert box with the following text: "Please select a file first"
         */
        cy.on('window:alert', rctfAlert)
        cy.on('window:confirm', rctfConfirm)
        cy.window().then(win => {
            // Actions performed within the function must be very efficient, as they are called on every step.
            win.alert = rctfAlert
            win.confirm = rctfConfirm

            // Prevent "Leave site?" dialogs since they cause tests to hang (especially important in the cloud).
            win.onbeforeunload = (event) => {
                event.stopImmediatePropagation()
            }
        })
    }

    BeforeStep((options) => {
        registerEventListeners()    

        cy.window().then(win => {
            if(win.oldOpen){
                // We've already stubbed it
                return
            }

            win.oldOpen = win.open
            cy.stub(win, 'open').callsFake((url, target, windowFeatures) => {
                /**
                 * Cypress only supports operating within a single browser tab.
                 * Modify any link targets to make sure they open within the existing tab.
                 */
                target = '_self'
                win.oldOpen(url, target, windowFeatures)
            })
        })
    })

    beforeEach(() => {
        window.registeredAlias = false

        // cy.window().then((win) => {
        //     cy.spy(win, 'initFileSelectAllCheckbox').as('breadcrumbs')
        // })
    })

    function abortEarly() {
        const invocationDetails = this.currentTest.invocationDetails
        if(invocationDetails === undefined){
            cy.log('Skipping abortEarly() logic because invocationDetails is undefined, likely because Cypress is retrying a failed test.')
            return
        }

        const currentFeature = invocationDetails.originalFile
        if (currentFeature === lastFailingFeature) {
            /**
             * One of the scenarios on this feature has already failed.  Skip the rest.
             * We want those to fail fast so that cloud build times are not unnecessarily inflated
             * (by as much as one timeout window for each failing scenario).
             * 
             * This solution was adapted from https://stackoverflow.com/questions/58657895/is-there-a-reliable-way-to-have-cypress-exit-as-soon-as-a-test-fails
             * Mark tried cypress-fail-fast first, but was unable to get it working for unknown reasons.
             */
            this.skip()
        }

        if (this.currentTest.state === 'failed') {
            lastFailingFeature = currentFeature
        }
    }

    beforeEach(abortEarly);
    afterEach(abortEarly);

    after(() => {
        if(
            stepCount === 0
            &&
            // If there is some other failure, let that message be displayed rather than overriding it
            !hadAnyFailure
        ){
            throw new Error('No steps were executed! Did this feature accidentally get committed before it was completed? Or should it have "REDUNDANT" in the filename?')
        }

        window.shouldShowAlerts = true
        registerEventListeners()

        cy.url().then((url) => {
            if(url === 'about:blank'){
                /**
                 * There was likely some error restoring the previosly saved url.
                 * Leave the previously saved url in places for troubleshooting.
                 */
                return
            }

            cy.task('saveCurrentURL', ({
                url: url,
                redcap_url_pre_survey: window.redcap_url_pre_survey,
                original_spec_path: window.original_spec_path,
                username: window.user_info.get_current_user(),
            }))
        })

        
        if (Cypress.config('isInteractive')) {
            Notification.requestPermission().then((permission) => {
                if (permission === "granted") {
                    const getStatus = () => {
                        if(lastFailingFeature){
                            return 'failed'
                        }
                        else{
                            return 'succeeded'
                        }
                    }

                    new Notification("Cypress test run " + getStatus())
                }
            })
        }
    })
}

// // This is what makes these functions available to outside scripts
module.exports = {
    rctf_initialize: rctf_initialize
}